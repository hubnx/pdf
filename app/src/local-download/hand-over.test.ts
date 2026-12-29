import { expect, test, vi } from "vitest";
import { browserShare } from "./hand-over.ts";

const file = new File(["%PDF-1.7"], "filled.pdf", { type: "application/pdf" });

test("Rule: without file sharing or with PDF sharing refused, the browser offers no Share", () => {
  const canShare = vi.fn<Navigator["canShare"]>(() => false);
  expect(browserShare({} as Navigator)).toBeNull();
  expect(browserShare({ share: vi.fn(), canShare } as unknown as Navigator)).toBeNull();
  const probe = canShare.mock.calls[0]![0]!.files![0]!;
  expect(probe.name).toMatch(/\.pdf$/);
  expect(probe.type).toBe(file.type);
  expect(probe.size).toBeGreaterThan(0);
});

test("Rule: only the file goes to the sheet, and only dismissal and a lost press are expected failures", async () => {
  const share = vi.fn<Navigator["share"]>().mockResolvedValue(undefined);
  const send = browserShare({ canShare: () => true, share } as unknown as Navigator)!;
  expect(await send(file)).toBe("shared");
  expect(share.mock.calls).toEqual([[{ files: [file] }]]);
  share.mockRejectedValueOnce(new DOMException("", "AbortError"));
  expect(await send(file)).toBe("dismissed");
  share.mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
  expect(await send(file)).toBe("needs-press");
  const failure = new TypeError();
  share.mockRejectedValueOnce(failure);
  await expect(send(file)).rejects.toBe(failure);
});
