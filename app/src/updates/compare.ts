import { compareVersions, validateStrict } from "compare-versions";

type ReleaseVersions = {
  installedVersion: string;
  latestVersion: string;
};

type ReleaseComparison =
  | { kind: "invalid"; field: keyof ReleaseVersions }
  | ({ kind: "available" | "current" | "ahead" } & ReleaseVersions);

function normalizeVersion(version: string): string | null {
  const normalized = version.replace(/^v/, "");
  return validateStrict(normalized) ? normalized : null;
}

export function compareRelease(versions: ReleaseVersions): ReleaseComparison {
  const installedVersion = normalizeVersion(versions.installedVersion);
  if (installedVersion === null) return { kind: "invalid", field: "installedVersion" };

  const latestVersion = normalizeVersion(versions.latestVersion);
  if (latestVersion === null) return { kind: "invalid", field: "latestVersion" };

  const order = compareVersions(latestVersion, installedVersion);
  const kind = order > 0 ? "available" : order < 0 ? "ahead" : "current";
  return { kind, installedVersion, latestVersion };
}
