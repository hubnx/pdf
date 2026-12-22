import { expect, test, vi } from "vitest";
import { compareRelease } from "./compare.ts";

test("a higher numeric minor version beats a lower minor with a higher patch", () => {
  const versions = { installedVersion: "1.9.9", latestVersion: "1.10.0" };
  expect(compareRelease(versions)).toEqual({ kind: "available", ...versions });
});

test("patch numbers are ordered numerically", () => {
  const versions = { installedVersion: "1.0.9", latestVersion: "1.0.10" };
  expect(compareRelease(versions)).toEqual({ kind: "available", ...versions });
});

test("equal versions are current", () => {
  const versions = { installedVersion: "1.2.3", latestVersion: "1.2.3" };
  expect(compareRelease(versions)).toEqual({ kind: "current", ...versions });
});

test("a single leading lowercase v is removed from either version", () => {
  expect(compareRelease({ installedVersion: "v1.0.0", latestVersion: "v2.0.0-dev.1" })).toEqual({
    kind: "available",
    installedVersion: "1.0.0",
    latestVersion: "2.0.0-dev.1",
  });
});

test("numeric prerelease identifiers are ordered numerically", () => {
  const versions = { installedVersion: "1.0.0-rc.2", latestVersion: "1.0.0-rc.10" };
  expect(compareRelease(versions)).toEqual({ kind: "available", ...versions });
});

test("a stable release follows its prereleases", () => {
  const versions = { installedVersion: "1.0.0-rc.1", latestVersion: "1.0.0" };
  expect(compareRelease(versions)).toEqual({ kind: "available", ...versions });
});

test("build metadata is preserved but does not affect precedence", () => {
  const versions = { installedVersion: "1.2.3+local.1", latestVersion: "1.2.3+release.2" };
  expect(compareRelease(versions)).toEqual({ kind: "current", ...versions });
});

test("a newer installation is ahead and gets no downgrade suggestion", () => {
  const versions = { installedVersion: "2.0.0", latestVersion: "1.9.9" };
  expect(compareRelease(versions)).toEqual({ kind: "ahead", ...versions });
});

test("an invalid installed version is reported first when both versions are invalid", () => {
  expect(compareRelease({ installedVersion: "1.2", latestVersion: "junk" })).toEqual({
    kind: "invalid",
    field: "installedVersion",
  });
});

test.each([
  ["missing components", "1.2"],
  ["junk", "release-1.2.3"],
  ["repeated prefixes", "vv1.2.3"],
  ["an uppercase prefix", "V1.2.3"],
  ["leading whitespace", " 1.2.3"],
  ["leading zeroes", "v1.02.3"],
  ["wildcards", "1.2.x"],
])("strict validation rejects %s in the latest version", (_, latestVersion) => {
  expect(compareRelease({ installedVersion: "1.0.0", latestVersion })).toEqual({
    kind: "invalid",
    field: "latestVersion",
  });
});

test("comparing a caller-selected release works without network access", ({ onTestFinished }) => {
  const fetch = vi.fn(() => { throw new Error("Network access is disabled"); });
  vi.stubGlobal("fetch", fetch);
  onTestFinished(() => { vi.unstubAllGlobals(); });

  const versions = { installedVersion: "1.0.0", latestVersion: "1.0.1" };
  expect(compareRelease(versions)).toEqual({ kind: "available", ...versions });
  expect(fetch).not.toHaveBeenCalled();
});
