import crypto from "node:crypto";

export type DesktopBuildMeta = {
  version: string;
  commitSha: string;
  builtAt: string;
  mainSha256: string;
  preloadSha256: string;
  rendererSha256: string;
  htmlSha256: string;
};

export type DesktopUpdateManifest = {
  buildId: string;
  version: string;
  minShellVersion: string;
  commitSha: string;
  createdAt: string;
  mainSha256: string;
  preloadSha256: string;
  rendererSha256: string;
  htmlSha256: string;
  installerUrl: string;
  installerSha256: string;
  installerSize: number;
  otaBundleUrl: string;
  otaBundleSha256: string;
  otaHtmlUrl: string;
  otaHtmlSha256: string;
};

export type DesktopUpdateDecision =
  | { kind: "none" }
  | { kind: "ota"; reason: string }
  | { kind: "installer"; reason: string };

export function sha256Buffer(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function isValidSha256Hex(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value.trim());
}

export function compareSemver(a: string, b: string): number {
  const pa = String(a || "0.0.0")
    .replace(/^v/i, "")
    .split(".")
    .map((p) => Number.parseInt(p, 10) || 0);
  const pb = String(b || "0.0.0")
    .replace(/^v/i, "")
    .split(".")
    .map((p) => Number.parseInt(p, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function isAllowedDesktopAssetUrl(urlStr: unknown, expectedRepo = "awwad203040/AwwadDownload"): boolean {
  if (typeof urlStr !== "string" || !urlStr.trim()) return false;
  try {
    const parsed = new URL(urlStr.trim());
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname === "github.com") {
      const prefix = `/${expectedRepo}/releases/download/windows-pc/`;
      return parsed.pathname.startsWith(prefix);
    }
    return parsed.hostname === "release-assets.githubusercontent.com";
  } catch {
    return false;
  }
}

export function decideDesktopUpdateAction(params: {
  shellMeta: DesktopBuildMeta;
  activeOtaRendererSha256?: string;
  activeOtaHtmlSha256?: string;
  manifest: DesktopUpdateManifest;
}): DesktopUpdateDecision {
  const { shellMeta, activeOtaRendererSha256, activeOtaHtmlSha256, manifest } = params;
  const currentRenderer = activeOtaRendererSha256 || shellMeta.rendererSha256;
  const currentHtml = activeOtaHtmlSha256 || shellMeta.htmlSha256;

  // Full NSIS installer update is required whenever shell version or main/preload bundles changed
  if (compareSemver(manifest.minShellVersion, shellMeta.version) > 0) {
    return { kind: "installer", reason: "min-shell-version" };
  }
  if (compareSemver(manifest.version, shellMeta.version) > 0) {
    return { kind: "installer", reason: "app-version" };
  }
  if (
    isValidSha256Hex(manifest.mainSha256) &&
    isValidSha256Hex(shellMeta.mainSha256) &&
    manifest.mainSha256.toLowerCase() !== shellMeta.mainSha256.toLowerCase()
  ) {
    return { kind: "installer", reason: "main-bundle" };
  }
  if (
    isValidSha256Hex(manifest.preloadSha256) &&
    isValidSha256Hex(shellMeta.preloadSha256) &&
    manifest.preloadSha256.toLowerCase() !== shellMeta.preloadSha256.toLowerCase()
  ) {
    return { kind: "installer", reason: "preload-bundle" };
  }

  // Instant zero-reinstall renderer OTA when only UI/logic changed
  const rendererChanged =
    isValidSha256Hex(manifest.otaBundleSha256) &&
    manifest.otaBundleSha256.toLowerCase() !== String(currentRenderer || "").toLowerCase();
  const htmlChanged =
    isValidSha256Hex(manifest.otaHtmlSha256) &&
    manifest.otaHtmlSha256.toLowerCase() !== String(currentHtml || "").toLowerCase();

  if (rendererChanged || htmlChanged) {
    return { kind: "ota", reason: rendererChanged ? "renderer-bundle" : "renderer-html" };
  }

  return { kind: "none" };
}
