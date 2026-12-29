import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCloudApiHandler, createMemoryStore } from "../cloud-api/src/app";
import { hashAdminPassword } from "../cloud-api/src/auth";
import {
  compareSemver,
  decideDesktopUpdateAction,
  isAllowedDesktopAssetUrl,
  sha256Buffer,
  type DesktopBuildMeta,
  type DesktopUpdateManifest,
} from "../desktop/src/update-helpers";

const H_MAIN_A = "a".repeat(64);
const H_MAIN_B = "b".repeat(64);
const H_PRE_A = "c".repeat(64);
const H_PRE_B = "d".repeat(64);
const H_REN_A = "1".repeat(64);
const H_REN_B = "2".repeat(64);
const H_HTML_A = "3".repeat(64);
const H_HTML_B = "4".repeat(64);

const baseShell: DesktopBuildMeta = {
  version: "2.0.0",
  commitSha: "abc1234",
  builtAt: "2026-12-29T08:00:00.000Z",
  mainSha256: H_MAIN_A,
  preloadSha256: H_PRE_A,
  rendererSha256: H_REN_A,
  htmlSha256: H_HTML_A,
};

function makeManifest(overrides: Partial<DesktopUpdateManifest> = {}): DesktopUpdateManifest {
  return {
    buildId: "abc1234-100",
    version: "2.0.0",
    minShellVersion: "2.0.0",
    commitSha: "abc1234",
    createdAt: "2026-12-29T08:00:00.000Z",
    mainSha256: H_MAIN_A,
    preloadSha256: H_PRE_A,
    rendererSha256: H_REN_A,
    htmlSha256: H_HTML_A,
    installerUrl: "https://github.com/awwad203040/AwwadDownload/releases/download/windows-pc/AwwadDownload-PC-Setup.exe",
    installerSha256: "e".repeat(64),
    installerSize: 158405570,
    otaBundleUrl: "https://github.com/awwad203040/AwwadDownload/releases/download/windows-pc/desktop-ota-renderer.js",
    otaBundleSha256: H_REN_A,
    otaHtmlUrl: "https://github.com/awwad203040/AwwadDownload/releases/download/windows-pc/desktop-ota-index.html",
    otaHtmlSha256: H_HTML_A,
    ...overrides,
  };
}

describe("Desktop auto-update helpers", () => {
  it("compares semantic versions accurately", () => {
    expect(compareSemver("2.0.0", "2.0.0")).toBe(0);
    expect(compareSemver("2.1.0", "2.0.9")).toBe(1);
    expect(compareSemver("2.0.0", "2.0.1")).toBe(-1);
    expect(compareSemver("v3.0.0", "2.9.9")).toBe(1);
  });

  it("allowlists only trusted HTTPS desktop release URLs", () => {
    expect(
      isAllowedDesktopAssetUrl(
        "https://github.com/awwad203040/AwwadDownload/releases/download/windows-pc/desktop-ota-manifest.json",
      ),
    ).toBe(true);
    expect(
      isAllowedDesktopAssetUrl("https://release-assets.githubusercontent.com/github-production-release-asset/123"),
    ).toBe(true);
    expect(
      isAllowedDesktopAssetUrl(
        "http://github.com/awwad203040/AwwadDownload/releases/download/windows-pc/desktop-ota-manifest.json",
      ),
    ).toBe(false);
    expect(
      isAllowedDesktopAssetUrl("https://github.com/evil/repo/releases/download/windows-pc/AwwadDownload-PC-Setup.exe"),
    ).toBe(false);
    expect(isAllowedDesktopAssetUrl("https://example.com/setup.exe")).toBe(false);
  });

  it("decides none, instant OTA, or silent NSIS installer appropriately", () => {
    expect(decideDesktopUpdateAction({ shellMeta: baseShell, manifest: makeManifest() })).toEqual({ kind: "none" });

    // Renderer-only change -> instant OTA
    expect(
      decideDesktopUpdateAction({
        shellMeta: baseShell,
        manifest: makeManifest({ rendererSha256: H_REN_B, otaBundleSha256: H_REN_B }),
      }),
    ).toEqual({ kind: "ota", reason: "renderer-bundle" });

    // Already applied OTA matches manifest -> none
    expect(
      decideDesktopUpdateAction({
        shellMeta: baseShell,
        activeOtaRendererSha256: H_REN_B,
        activeOtaHtmlSha256: H_HTML_B,
        manifest: makeManifest({
          rendererSha256: H_REN_B,
          otaBundleSha256: H_REN_B,
          htmlSha256: H_HTML_B,
          otaHtmlSha256: H_HTML_B,
        }),
      }),
    ).toEqual({ kind: "none" });

    // Main/preload or version change -> silent full NSIS installer
    expect(
      decideDesktopUpdateAction({
        shellMeta: baseShell,
        manifest: makeManifest({ mainSha256: H_MAIN_B }),
      }),
    ).toEqual({ kind: "installer", reason: "main-bundle" });
    expect(
      decideDesktopUpdateAction({
        shellMeta: baseShell,
        manifest: makeManifest({ preloadSha256: H_PRE_B }),
      }),
    ).toEqual({ kind: "installer", reason: "preload-bundle" });
    expect(
      decideDesktopUpdateAction({
        shellMeta: baseShell,
        manifest: makeManifest({ version: "2.1.0" }),
      }),
    ).toEqual({ kind: "installer", reason: "app-version" });
  });

  it("computes SHA-256 hex digest", () => {
    expect(sha256Buffer(Buffer.from("awwad-download", "utf8"))).toMatch(/^[a-f0-9]{64}$/);
  });

  describe("Cloud API GET /api/desktop/updates", () => {
    let server: http.Server;
    let baseUrl = "";
    let fetchCalls = 0;

    beforeAll(async () => {
      const manifest = makeManifest({ buildId: "test-pc-001" });
      const handler = createCloudApiHandler({
        store: createMemoryStore(),
        projectId: "test-proj",
        databaseId: "test-db",
        repo: "awwad203040/AwwadDownload",
        githubOtaToken: "",
        authEnv: {
          adminEmail: "admin@example.com",
          adminPasswordHash: hashAdminPassword("StrongPass#2026"),
          tokenSecret: "test-secret-0123456789abcdef0123456789abcdef",
          tokenTtlSeconds: 3600,
        },
        now: () => 1_798_700_000_000,
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.includes("/releases/download/windows-pc/desktop-ota-manifest.json")) {
            fetchCalls += 1;
            // Prefix with UTF-8 BOM to ensure server strips it cleanly
            return new Response(`\uFEFF${JSON.stringify(manifest)}`, {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
          return new Response("Not Found", { status: 404 });
        },
      });
      server = http.createServer(handler);
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
    });

    afterAll(async () => {
      if (server) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("returns BOM-free manifest JSON and caches it briefly", async () => {
      const r1 = await fetch(`${baseUrl}/api/desktop/updates`);
      expect(r1.status).toBe(200);
      const j1 = (await r1.json()) as DesktopUpdateManifest;
      expect(j1.buildId).toBe("test-pc-001");
      expect(fetchCalls).toBe(1);

      const r2 = await fetch(`${baseUrl}/api/desktop/updates`);
      expect(r2.status).toBe(200);
      expect(fetchCalls).toBe(1);
    });
  });
});
