import { mkdtemp, open, readdir, readFile, readlink, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { saveSignedCopy, SignedCopyError, SignedCopyExistsError } from "./save-signed-copy.ts";

vi.mock(import("node:fs/promises"), async importOriginal => {
  const files = await importOriginal();
  return { ...files, open: vi.fn(files.open) };
});

const originalBytes = Buffer.from([0, 1, 2, 255]);
const signedBytes = new Uint8Array([3, 0, 255, 4]);
let folder: string;
let originalPath: string;
let copyPath: string;

beforeEach(async ({ onTestFinished }) => {
  folder = await mkdtemp(join(tmpdir(), "signed-copy-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  originalPath = join(folder, "Report.pdf");
  copyPath = join(folder, "Report (signed).pdf");
  vi.mocked(open).mockReset();
});

test.each([
  ["東京.案.v2.PDF", "東京.案.v2 (signed).pdf"],
  ["Report", "Report (signed).pdf"],
  ["Report.pdf.backup", "Report.pdf.backup (signed).pdf"],
  ["Report (signed).pdf", "Report (signed) (signed).pdf"],
])("saves %s beside the original as %s", async (source, destination) => {
  const path = join(folder, source);
  await writeFile(path, originalBytes);
  const saved = await saveSignedCopy({ originalPath: path, signedBytes });
  expect(saved).toBe(join(folder, destination));
  expect((await readdir(folder)).sort()).toEqual([source, destination].sort());
});

test("only the supplied byte view reaches the private copy and the original stays byte-identical", async () => {
  await writeFile(originalPath, originalBytes);
  const guarded = new Uint8Array([99, ...signedBytes, 88]);
  await saveSignedCopy({ originalPath, signedBytes: guarded.subarray(1, -1) });
  expect(open).toHaveBeenCalledWith(copyPath, "wx", 0o600);
  expect(await readFile(copyPath)).toEqual(Buffer.from(signedBytes));
  expect(await readFile(originalPath)).toEqual(originalBytes);
  if (process.platform !== "win32") expect((await stat(copyPath)).mode & 0o077).toBe(0);
});

test("relative paths and empty output are refused before opening a file", async () => {
  await expect(saveSignedCopy({ originalPath: join("inbox", "Report.pdf"), signedBytes })).rejects.toThrow(/full path/);
  await expect(saveSignedCopy({ originalPath, signedBytes: new Uint8Array() })).rejects.toThrow(/empty/);
  expect(open).not.toHaveBeenCalled();
  expect(await readdir(folder)).toEqual([]);
});

test("a collision leaves the existing copy and original untouched without choosing another name", async () => {
  await writeFile(originalPath, originalBytes);
  await writeFile(copyPath, "earlier copy");
  await expect(saveSignedCopy({ originalPath, signedBytes })).rejects.toThrow(SignedCopyExistsError);
  expect(await readFile(originalPath)).toEqual(originalBytes);
  expect(await readFile(copyPath, "utf8")).toBe("earlier copy");
  expect(await readdir(folder)).toHaveLength(2);
});

test.for(["Report.pdf", "missing.pdf"])("a symlink to %s is a collision and stays in place", async (name, { skip }) => {
  await writeFile(originalPath, originalBytes);
  const target = join(folder, name);
  try {
    await symlink(target, copyPath, "file");
  } catch (error) {
    if (process.platform === "win32" && (error as NodeJS.ErrnoException).code === "EPERM") {
      skip("Creating a symlink needs permission on Windows.");
    }
    throw error;
  }
  await expect(saveSignedCopy({ originalPath, signedBytes })).rejects.toThrow(SignedCopyExistsError);
  expect(await readlink(copyPath)).toBe(target);
  expect(await readFile(originalPath)).toEqual(originalBytes);
  expect(await readdir(folder)).toHaveLength(2);
});

test("concurrent saves leave exactly one winner's complete output", async () => {
  await writeFile(originalPath, originalBytes);
  const outputs = [Buffer.alloc(600_000, 1), Buffer.alloc(750_000, 2)];
  const results = await Promise.allSettled(outputs.map(bytes => saveSignedCopy({ originalPath, signedBytes: bytes })));
  const winner = results.findIndex(result => result.status === "fulfilled");
  expect(results[winner]).toEqual({ status: "fulfilled", value: copyPath });
  expect(results[1 - winner]).toEqual({ status: "rejected", reason: expect.any(SignedCopyExistsError) });
  expect((await readFile(copyPath)).equals(outputs[winner]!)).toBe(true);
  expect(await readFile(originalPath)).toEqual(originalBytes);
  expect(await readdir(folder)).toHaveLength(2);
});

test("a missing parent reports the missing folder without exposing a path or creating it", async () => {
  const missing = join(folder, "missing", "private.pdf");
  await expect(saveSignedCopy({ originalPath: missing, signedBytes })).rejects.toMatchObject({
    name: "SignedCopyError", message: "The original folder couldn't be found.",
  });
  expect(await readdir(folder)).toEqual([]);
});

test("a permission failure reports a creation error without exposing the file name", async () => {
  vi.mocked(open).mockRejectedValueOnce(Object.assign(new Error(`Access denied to ${copyPath}`), { code: "EACCES" }));
  await expect(saveSignedCopy({ originalPath, signedBytes })).rejects.toMatchObject({
    name: "SignedCopyError", message: "Couldn't create a signed copy beside the original.",
  });
});

test("a failed write closes the handle, warns of an incomplete copy and leaves it in place", async () => {
  await writeFile(originalPath, originalBytes);
  const file = await open(copyPath, "wx");
  vi.mocked(open).mockResolvedValueOnce(file);
  vi.spyOn(file, "writeFile").mockImplementationOnce(async () => {
    await file.write(signedBytes.subarray(0, 1));
    throw new Error("Disk full");
  });
  const close = vi.spyOn(file, "close");
  const saving = saveSignedCopy({ originalPath, signedBytes });
  await expect(saving).rejects.toThrow(SignedCopyError);
  await expect(saving).rejects.toThrow(/copy may be incomplete/);
  expect(close).toHaveBeenCalledTimes(1);
  expect(await readFile(copyPath)).toEqual(Buffer.from(signedBytes.subarray(0, 1)));
  expect(await readFile(originalPath)).toEqual(originalBytes);
});

test("a failed close after writing warns of an incomplete copy instead of returning the path", async () => {
  await writeFile(originalPath, originalBytes);
  const file = await open(copyPath, "wx");
  vi.mocked(open).mockResolvedValueOnce(file);
  const close = file.close.bind(file);
  vi.spyOn(file, "close").mockImplementationOnce(async () => {
    await close();
    throw new Error("Close failed");
  });
  await expect(saveSignedCopy({ originalPath, signedBytes })).rejects.toMatchObject({
    name: "SignedCopyError", message: expect.stringContaining("copy may be incomplete"),
  });
  expect(await readFile(copyPath)).toEqual(Buffer.from(signedBytes));
});
