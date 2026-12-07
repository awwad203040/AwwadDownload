import type { Express, Request, Response } from "express";

const MANIFEST_URL =
  "https://github.com/awwad203040/AwwadDownload/releases/latest/download/expo-update-manifest.json";
const CACHE_MS = 30_000;

type UpdateManifest = {
  id: string;
  runtimeVersion: string;
  launchAsset: { url: string };
  assets: Array<{ url: string }>;
};

type CachedManifest = {
  expiresAt: number;
  body: string;
  manifest: UpdateManifest;
};

let cachedManifest: CachedManifest | null = null;
let cachedUntil = 0;
let pendingFetch: Promise<CachedManifest | null> | null = null;

function setProtocolHeaders(res: Response): void {
  res.setHeader("expo-protocol-version", "1");
  res.setHeader("expo-sfv-version", "0");
  res.setHeader("expo-manifest-filters", "");
  res.setHeader("expo-server-defined-headers", "");
  res.setHeader("cache-control", "private, max-age=0");
}

function isReleaseAssetUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname === "github.com" &&
      url.pathname.startsWith("/awwad203040/AwwadDownload/releases/download/")
    );
  } catch {
    return false;
  }
}

async function getLatestManifest(): Promise<CachedManifest | null> {
  if (cachedUntil > Date.now()) {
    return cachedManifest;
  }
  if (pendingFetch) return pendingFetch;

  pendingFetch = (async () => {
    const response = await fetch(MANIFEST_URL, {
      headers: {
        Accept: "application/json, application/octet-stream;q=0.9, */*;q=0.8",
        "User-Agent": "AwwadDownload-Expo-Updates/1.0",
      },
      signal: AbortSignal.timeout(12_000),
    });

    if (response.status === 404) {
      cachedManifest = null;
      cachedUntil = Date.now() + CACHE_MS;
      return null;
    }
    if (!response.ok) {
      throw new Error(`GitHub Release returned HTTP ${response.status}.`);
    }

    const body = await response.text();
    const manifest = JSON.parse(body) as UpdateManifest;
    if (
      typeof manifest.id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(manifest.id) ||
      typeof manifest.runtimeVersion !== "string" ||
      !manifest.launchAsset ||
      !Array.isArray(manifest.assets) ||
      !isReleaseAssetUrl(manifest.launchAsset.url) ||
      !manifest.assets.every((asset) => isReleaseAssetUrl(asset?.url))
    ) {
      throw new Error("The latest GitHub Release does not contain a valid Android update manifest.");
    }

    cachedManifest = {
      expiresAt: Date.now() + CACHE_MS,
      body,
      manifest,
    };
    cachedUntil = cachedManifest.expiresAt;
    return cachedManifest;
  })();

  try {
    return await pendingFetch;
  } finally {
    pendingFetch = null;
  }
}

function isCurrentUpdate(req: Request, manifest: UpdateManifest): boolean {
  const currentId = req.header("expo-current-update-id");
  return typeof currentId === "string" && currentId.toLowerCase() === manifest.id.toLowerCase();
}

export function registerUpdateRoutes(app: Express): void {
  app.get("/api/updates", async (req, res) => {
    setProtocolHeaders(res);

    const protocolVersion = req.header("expo-protocol-version");
    const platform = req.header("expo-platform");
    const runtimeVersion = req.header("expo-runtime-version");

    if (protocolVersion !== "1") {
      res.status(406).json({ error: "Only Expo Updates protocol version 1 is supported." });
      return;
    }
    if (platform !== "android") {
      res.status(404).json({ error: "No update is available for this platform." });
      return;
    }
    if (!runtimeVersion) {
      res.status(400).json({ error: "The expo-runtime-version header is required." });
      return;
    }

    try {
      const latest = await getLatestManifest();
      if (
        !latest ||
        latest.manifest.runtimeVersion !== runtimeVersion ||
        isCurrentUpdate(req, latest.manifest)
      ) {
        res.status(204).end();
        return;
      }

      res.status(200);
      res.setHeader("content-type", "application/expo+json; charset=utf-8");
      res.send(Buffer.from(latest.body, "utf8"));
    } catch (error) {
      console.error("[updates] failed to load latest update manifest", error);
      res.status(502).json({ error: "The update service is temporarily unavailable." });
    }
  });
}
