import crypto from "node:crypto";
import type http from "node:http";
import path from "node:path";
import {
  adContentTypeLabel,
  buildAdminToUserCodeWhatsAppUrl,
  buildUserToAdminWhatsAppUrl,
  clampDurationDays,
  clampMaxDevices,
  computeExpiresAtIso,
  DEFAULT_APP_CONTROL_CONFIG,
  evaluateVideoPolicy,
  isAdCurrentlyVisible,
  isPlatformAllowedForCode,
  normalizeActivationCodeInput,
  normalizeActivationGateConfig,
  normalizeActivationPlatform,
  normalizeAdminListFilter,
  normalizeAllowedPlatforms,
  normalizeAppControlConfig,
  normalizePhoneForWhatsApp,
  normalizeVideoDownloadPolicy,
  sanitizeActivationCodeRecord,
  sanitizeActivationPhoneDisplay,
  sanitizeActivationRequest,
  sanitizeAdBanner,
  sanitizeAdSubmission,
  type ActivationCodeRecord,
  type ActivationRequestRecord,
  type AdBannerItem,
  type AdSubmissionItem,
  type AdminDashboardStats,
  type AppControlConfig,
  type BroadcastMessage,
  type DeviceChatMessage,
  type DeviceConversation,
  type PublicActivationState,
} from "../../shared/app-control";
import {
  checkContentSafety,
  INAPPROPRIATE_CONTENT_MESSAGE,
} from "../../shared/content-safety";
import {
  isAdminAuthConfigured,
  issueAdminJwt,
  LoginAttemptLimiter,
  verifyAdminCredentials,
  verifyAdminJwt,
  type AdminAuthEnv,
} from "./auth";
import { ADMIN_WEB_HTML } from "./admin-html";
import { APP_ICON_JPG_BYTES, renderAppDownloadHtml, renderWindowsDownloadHtml } from "./app-download-html";
import { SUBMIT_AD_WEB_HTML } from "./submit-ad-html";

export type FirestoreFields = Record<string, { stringValue?: string; integerValue?: string }>;

export type DocumentStore = {
  get(docPath: string): Promise<FirestoreFields | null>;
  set(docPath: string, fields: FirestoreFields): Promise<void>;
  list(collectionPath: string): Promise<Array<{ name: string; fields: FirestoreFields }>>;
  delete(docPath: string): Promise<void>;
};

export function createMemoryStore(): DocumentStore {
  const docs = new Map<string, FirestoreFields>();
  return {
    async get(docPath) {
      return docs.get(docPath) ?? null;
    },
    async set(docPath, fields) {
      docs.set(docPath, fields);
    },
    async list(collectionPath) {
      const prefix = `${collectionPath.replace(/\/+$/, "")}/`;
      const out: Array<{ name: string; fields: FirestoreFields }> = [];
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/")) {
          out.push({ name: k, fields: v });
        }
      }
      return out;
    },
    async delete(docPath) {
      docs.delete(docPath);
    },
  };
}

export type CloudApiConfig = {
  projectId: string;
  databaseId: string;
  repo: string;
  githubOtaToken: string;
  authEnv: AdminAuthEnv;
  store: DocumentStore;
  now?: () => number;
  fetchImpl?: typeof fetch;
  maxLoginAttempts?: number;
  loginLockoutWindowMs?: number;
};

type UpdateManifest = {
  id: string;
  runtimeVersion: string;
  launchAsset: { url: string; [key: string]: unknown };
  assets: Array<{ url: string; [key: string]: unknown }>;
  extra?: { expoClient?: Record<string, unknown>; [key: string]: unknown };
  [key: string]: unknown;
};

type FastInspectResult = {
  ok: boolean;
  blocked?: boolean;
  blockReason?: string;
  policyBlocked?: boolean;
  policyReason?: string;
  policyType?: string;
  matchedCategory?: string;
  matchedCategoryLabel?: string;
  title?: string;
  description?: string;
  duration?: number | null;
  thumbnail?: string;
  uploader?: string;
  uploaderUrl?: string;
  platform?: string;
  resolvedUrl: string;
  heights?: number[];
  isFamilyFriendly?: boolean | null;
  possiblySensitive?: boolean | null;
  ageRestricted?: boolean | null;
  rating?: string;
};

const OTA_CACHE_MS = 30_000;
const CHUNK_CHAR_SIZE = 700_000;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_MEDIA_CACHE_BYTES = 32 * 1024 * 1024;
const INSPECT_CACHE_MS = 10 * 60 * 1000;
const ALLOWED_MEDIA_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".mov", ".m4v", ".webm"]);
const MEDIA_MIME_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
};

const ALLOWED_INSPECT_DOMAINS = [
  "youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "tiktok.com",
  "instagram.com",
  "instagr.am",
  "facebook.com",
  "fb.watch",
  "fb.com",
  "x.com",
  "twitter.com",
  "t.co",
  "vimeo.com",
  "dailymotion.com",
  "dai.ly",
  "reddit.com",
  "redd.it",
  "twitch.tv",
  "pinterest.com",
  "pin.it",
  "soundcloud.com",
  "snapchat.com",
  "threads.net",
  "bilibili.com",
];

function isAllowedSocialHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return ALLOWED_INSPECT_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

function classifyPlatformName(urlStr: string): string {
  const lower = urlStr.toLowerCase();
  if (lower.includes("youtube.com") || lower.includes("youtu.be") || lower.includes("youtube-nocookie.com")) return "YouTube";
  if (lower.includes("tiktok.com")) return "TikTok";
  if (lower.includes("instagram.com") || lower.includes("instagr.am")) return "Instagram";
  if (lower.includes("facebook.com") || lower.includes("fb.watch") || lower.includes("fb.com")) return "Facebook";
  if (lower.includes("x.com") || lower.includes("twitter.com") || lower.includes("t.co")) return "X";
  return "منصة أخرى";
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#([0-9]+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function extractMetaContent(html: string, keys: string[]): string {
  for (const key of keys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const patterns = [
      new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, "i"),
      new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["']${escaped}["']`, "i"),
    ];
    for (const re of patterns) {
      const m = html.match(re);
      if (m?.[1]) {
        const val = decodeHtmlEntities(m[1]);
        if (val) return val;
      }
    }
  }
  return "";
}

async function readHeadText(res: Response, maxBytes = 180_000): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } catch {
    // Use whatever bytes were already read
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}

function sanitizeDeviceId(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  return cleaned.length >= 6 ? cleaned : "";
}

async function runInBatches<T, R>(items: T[], batchSize: number, fn: (item: T, idx: number) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize);
    const batchResults = await Promise.all(slice.map((item, offset) => fn(item, i + offset)));
    results.push(...batchResults);
  }
  return results;
}

function getRequestOrigin(req: http.IncomingMessage): string {
  const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  return host ? `${proto}://${host}` : "";
}

function getClientIp(req: http.IncomingMessage): string {
  return String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "anon").split(",")[0].trim();
}

function sendJson(res: http.ServerResponse, status: number, data: unknown, extraHeaders: Record<string, string> = {}) {
  const body = Buffer.from(JSON.stringify(data), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, expo-protocol-version, expo-platform, expo-runtime-version, expo-current-update-id",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    ...extraHeaders,
  });
  res.end(body);
}

async function readRawBody(req: http.IncomingMessage, maxBytes = MAX_UPLOAD_BYTES): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(req: http.IncomingMessage, maxBytes = 15 * 1024 * 1024): Promise<Record<string, unknown>> {
  const raw = (await readRawBody(req, maxBytes)).toString("utf8").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function createCloudApiHandler(cfg: CloudApiConfig) {
  const now = cfg.now ?? (() => Date.now());
  const doFetch = cfg.fetchImpl ?? fetch;
  const store = cfg.store;
  const loginLimiter = new LoginAttemptLimiter(cfg.maxLoginAttempts ?? 5, cfg.loginLockoutWindowMs ?? 15 * 60 * 1000);
  const rateBuckets = new Map<string, number[]>();
  const mediaMemoryCache = new Map<string, { mimeType: string; bytes: Buffer }>();
  let mediaCacheTotalBytes = 0;

  const inspectCache = new Map<string, { expiresAt: number; data: FastInspectResult }>();
  const otaCache = new Map<
    string,
    | { expiresAt: number; body: string; manifest: UpdateManifest; privateAssets?: Map<string, { apiUrl: string; contentType: string }> }
    | { expiresAt: number; missing: true }
  >();
  const privateAssetIndex = new Map<string, { apiUrl: string; contentType: string; expiresAt: number }>();
  let desktopManifestCache: { expiresAt: number; payload: Record<string, unknown> } | { expiresAt: number; missing: true } | null = null;
  const githubReleaseLatest = `https://github.com/${cfg.repo}/releases/latest/download`;

  function putMediaCache(fileId: string, mimeType: string, bytes: Buffer): void {
    if (bytes.length === 0 || bytes.length > MAX_MEDIA_CACHE_BYTES) return;
    const existing = mediaMemoryCache.get(fileId);
    if (existing) {
      mediaCacheTotalBytes -= existing.bytes.length;
      mediaMemoryCache.delete(fileId);
    }
    while (mediaCacheTotalBytes + bytes.length > MAX_MEDIA_CACHE_BYTES && mediaMemoryCache.size > 0) {
      const oldestKey = mediaMemoryCache.keys().next().value;
      if (!oldestKey) break;
      const evicted = mediaMemoryCache.get(oldestKey);
      mediaMemoryCache.delete(oldestKey);
      if (evicted) mediaCacheTotalBytes -= evicted.bytes.length;
    }
    mediaMemoryCache.set(fileId, { mimeType, bytes });
    mediaCacheTotalBytes += bytes.length;
  }

  function isRateLimited(req: http.IncomingMessage, bucket: string, maxRequests: number, windowMs: number): boolean {
    const key = `${bucket}:${getClientIp(req)}`;
    const t = now();
    const timestamps = (rateBuckets.get(key) || []).filter((ts) => t - ts < windowMs);
    if (timestamps.length >= maxRequests) {
      rateBuckets.set(key, timestamps);
      return true;
    }
    timestamps.push(t);
    rateBuckets.set(key, timestamps);
    if (rateBuckets.size > 500) {
      const oldest = rateBuckets.keys().next().value;
      if (oldest) rateBuckets.delete(oldest);
    }
    return false;
  }

  function requireAdminAuth(req: http.IncomingMessage, res: http.ServerResponse): { ok: true; email: string; exp: number } | { ok: false } {
    if (!isAdminAuthConfigured(cfg.authEnv)) {
      sendJson(res, 503, { error: "بيانات دخول المسؤول غير مضبوطة على السيرفر" });
      return { ok: false };
    }
    const auth = String(req.headers.authorization || "");
    const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    const verified = verifyAdminJwt(token, cfg.authEnv.adminEmail, cfg.authEnv.tokenSecret, now());
    if (!verified.ok) {
      sendJson(res, 401, {
        error: verified.reason === "expired" ? "انتهت صلاحية جلسة المسؤول، يرجى تسجيل الدخول مجددًا" : "غير مصرح — هذه العملية مخصصة للمسؤول فقط",
        code: verified.reason,
      });
      return { ok: false };
    }
    return verified;
  }

  async function getConfigState(): Promise<AppControlConfig> {
    const fields = await store.get("appControl/state");
    if (fields?.configJson?.stringValue) {
      return normalizeAppControlConfig(JSON.parse(fields.configJson.stringValue));
    }
    const initial: AppControlConfig = {
      ...DEFAULT_APP_CONTROL_CONFIG,
      updatedAt: new Date(now()).toISOString(),
    };
    await saveConfigState(initial);
    return initial;
  }

  async function saveConfigState(config: AppControlConfig): Promise<AppControlConfig> {
    const existing = await store.get("appControl/state");
    const clean = normalizeAppControlConfig({
      ...config,
      updatedAt: new Date(now()).toISOString(),
    });
    await store.set("appControl/state", {
      ...(existing || {}),
      configJson: { stringValue: JSON.stringify(clean) },
      updatedAt: { stringValue: clean.updatedAt },
    });
    inspectCache.clear();
    return clean;
  }

  function isReleaseAssetUrl(value: unknown): value is string {
    if (typeof value !== "string") return false;
    try {
      const u = new URL(value);
      return (
        u.protocol === "https:" &&
        u.hostname === "github.com" &&
        u.pathname.startsWith(`/${cfg.repo}/releases/download/`)
      );
    } catch {
      return false;
    }
  }

  function hydrateManifestExpoClient(manifest: UpdateManifest, isAdminManifest: boolean): UpdateManifest {
    if (manifest.extra?.expoClient) return manifest;
    const scheme = isAdminManifest ? "awwadadmin" : "manus267488805331524";
    const pkg = isAdminManifest ? "space.manus.awadload.admin" : "space.manus.awadload.t267488805331524";
    return {
      ...manifest,
      extra: {
        ...(manifest.extra || {}),
        expoClient: {
          name: isAdminManifest ? "Awwad Admin" : "Awwad Download",
          slug: "awadload",
          version: "2.0.0",
          scheme,
          android: { package: pkg },
          ios: { bundleIdentifier: pkg },
          extra: { adminEdition: isAdminManifest },
        },
      },
    };
  }

  async function fetchPublicManifest(url: string) {
    const cached = otaCache.get(url);
    if (cached && cached.expiresAt > now()) {
      return "missing" in cached ? null : cached;
    }
    const res = await doFetch(url, {
      headers: {
        Accept: "application/json, */*;q=0.8",
        "User-Agent": "AwwadDownload-CloudRun-OTA/1.0",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) {
      otaCache.set(url, { expiresAt: now() + OTA_CACHE_MS, missing: true });
      return null;
    }
    if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
    const parsed = JSON.parse(await res.text()) as UpdateManifest;
    if (
      typeof parsed.id !== "string" ||
      typeof parsed.runtimeVersion !== "string" ||
      !parsed.launchAsset ||
      !Array.isArray(parsed.assets) ||
      !isReleaseAssetUrl(parsed.launchAsset.url) ||
      !parsed.assets.every((a) => isReleaseAssetUrl(a?.url))
    ) {
      throw new Error("Invalid OTA manifest");
    }
    const isAdminManifest = url.includes("admin") || parsed.runtimeVersion === "c941741a13289e49be44b00e54fc6ee3ab4702cc";
    const hydrated = hydrateManifestExpoClient(parsed, isAdminManifest);
    const entry = { expiresAt: now() + OTA_CACHE_MS, body: JSON.stringify(hydrated), manifest: hydrated };
    otaCache.set(url, entry);
    return entry;
  }

  async function fetchPrivateRepoManifests(origin: string, manifestNames: string[]): Promise<Array<{ body: string; manifest: UpdateManifest }>> {
    const cacheKey = `private:${origin}:${manifestNames.join(",")}`;
    const cached = otaCache.get(cacheKey);
    if (cached && cached.expiresAt > now()) {
      return "missing" in cached ? [] : [{ body: cached.body, manifest: cached.manifest }];
    }

    const releaseRes = await doFetch(`https://api.github.com/repos/${cfg.repo}/releases/latest`, {
      headers: {
        Authorization: `Bearer ${cfg.githubOtaToken}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "AwwadDownload-CloudRun-OTA/1.0",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!releaseRes.ok) return [];
    const releaseData = (await releaseRes.json()) as {
      assets?: Array<{ id: number; name: string; url: string; content_type?: string }>;
    };
    const releaseAssets = Array.isArray(releaseData.assets) ? releaseData.assets : [];
    const byName = new Map(releaseAssets.map((a) => [a.name, a]));

    const results: Array<{ body: string; manifest: UpdateManifest }> = [];
    for (const mName of manifestNames) {
      const mAsset = byName.get(mName);
      if (!mAsset) continue;
      const mRes = await doFetch(mAsset.url, {
        headers: {
          Authorization: `Bearer ${cfg.githubOtaToken}`,
          Accept: "application/octet-stream",
          "User-Agent": "AwwadDownload-CloudRun-OTA/1.0",
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (!mRes.ok) continue;
      const parsed = JSON.parse(await mRes.text()) as UpdateManifest;
      if (typeof parsed.id !== "string" || typeof parsed.runtimeVersion !== "string" || !parsed.launchAsset || !Array.isArray(parsed.assets)) {
        continue;
      }

      const rewriteAssetUrl = (rawAssetUrl: string, fallbackContentType: string): string => {
        const filename = decodeURIComponent(rawAssetUrl.split("/").pop() || "");
        const matchedAsset = byName.get(filename);
        if (!matchedAsset) return rawAssetUrl;
        const assetKey = String(matchedAsset.id);
        privateAssetIndex.set(assetKey, {
          apiUrl: matchedAsset.url,
          contentType: fallbackContentType || matchedAsset.content_type || "application/octet-stream",
          expiresAt: now() + 60 * 60 * 1000,
        });
        return `${origin}/api/updates/asset/${encodeURIComponent(assetKey)}`;
      };

      const isAdminManifest = mName.includes("admin") || parsed.runtimeVersion === "c941741a13289e49be44b00e54fc6ee3ab4702cc";
      const rewritten: UpdateManifest = hydrateManifestExpoClient(
        {
          ...parsed,
          launchAsset: {
            ...parsed.launchAsset,
            url: rewriteAssetUrl(parsed.launchAsset.url, String(parsed.launchAsset.contentType || "application/javascript")),
          },
          assets: parsed.assets.map((a) => ({
            ...a,
            url: rewriteAssetUrl(a.url, String(a.contentType || "application/octet-stream")),
          })),
        },
        isAdminManifest,
      );
      results.push({ body: JSON.stringify(rewritten), manifest: rewritten });
    }
    return results;
  }

  async function storeMediaBuffer(
    req: http.IncomingMessage,
    rawName: string,
    buf: Buffer,
  ): Promise<{ ok: true; url: string; filename: string } | { ok: false; error: string }> {
    const filenameSafety = checkContentSafety({ filename: rawName });
    if (filenameSafety.blocked) {
      return { ok: false, error: filenameSafety.reason || INAPPROPRIATE_CONTENT_MESSAGE };
    }
    if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
      return { ok: false, error: "حجم الملف يجب أن يكون 20 ميجابايت أو أقل" };
    }
    const extRaw = path.extname(rawName || "banner.jpg").toLowerCase();
    const ext = ALLOWED_MEDIA_EXTS.has(extRaw) ? extRaw : ".jpg";
    const mimeType = MEDIA_MIME_MAP[ext] || "application/octet-stream";
    const fileId = `banner-${now().toString(36)}-${crypto.randomBytes(4).toString("hex")}${ext}`;
    const normalizedB64 = buf.toString("base64");
    const chunkCount = Math.ceil(normalizedB64.length / CHUNK_CHAR_SIZE);

    await runInBatches(
      Array.from({ length: chunkCount }, (_, i) => i),
      10,
      (i) =>
        store.set(`adMediaChunks/${fileId}_${i}`, {
          data: { stringValue: normalizedB64.slice(i * CHUNK_CHAR_SIZE, (i + 1) * CHUNK_CHAR_SIZE) },
        }),
    );
    await store.set(`adMedia/${fileId}`, {
      mimeType: { stringValue: mimeType },
      chunkCount: { integerValue: String(chunkCount) },
      sizeBytes: { integerValue: String(buf.length) },
      createdAt: { stringValue: new Date(now()).toISOString() },
    });
    putMediaCache(fileId, mimeType, buf);

    const origin = getRequestOrigin(req);
    const url = origin ? `${origin}/ad-media/${fileId}` : `/ad-media/${fileId}`;
    return { ok: true, url, filename: fileId };
  }

  async function inspectViaYouTubeOembed(url: string): Promise<FastInspectResult | null> {
    const res = await doFetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, {
      signal: AbortSignal.timeout(3500),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      author_url?: string;
      thumbnail_url?: string;
    };
    if (!data.title) return null;
    return {
      ok: true,
      title: data.title,
      uploader: data.author_name || "",
      uploaderUrl: data.author_url || undefined,
      thumbnail: data.thumbnail_url || "",
      duration: null,
      platform: "YouTube",
      resolvedUrl: url,
      heights: [],
    };
  }

  async function inspectViaTikWm(url: string): Promise<FastInspectResult | null> {
    const res = await doFetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`, {
      signal: AbortSignal.timeout(4000),
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      code?: number;
      data?: {
        title?: string;
        duration?: number;
        cover?: string;
        origin_cover?: string;
        hdplay?: string;
        nsfw?: boolean;
        author?: { nickname?: string; unique_id?: string };
      };
    };
    const d = json.data;
    if (json.code !== 0 || !d) return null;
    return {
      ok: true,
      title: d.title || "فيديو TikTok",
      duration: typeof d.duration === "number" && d.duration > 0 ? d.duration : null,
      thumbnail: d.cover || d.origin_cover || "",
      uploader: d.author?.nickname || d.author?.unique_id || "",
      uploaderUrl: d.author?.unique_id ? `https://www.tiktok.com/@${d.author.unique_id}` : undefined,
      platform: "TikTok",
      resolvedUrl: url,
      heights: d.hdplay ? [1080, 720, 480] : [720, 480, 360],
      ageRestricted: d.nsfw === true ? true : null,
    };
  }

  async function inspectViaFxTwitter(url: string): Promise<FastInspectResult | null> {
    const parsed = new URL(url);
    const match = parsed.pathname.match(/\/([^/]+)\/status\/(\d+)/i);
    if (!match) return null;
    const [, handle, id] = match;
    const res = await doFetch(`https://api.fxtwitter.com/${handle}/status/${id}`, {
      signal: AbortSignal.timeout(3500),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      tweet?: {
        text?: string;
        possibly_sensitive?: boolean;
        author?: { name?: string; screen_name?: string };
        media?: {
          videos?: Array<{ thumbnail_url?: string; duration?: number; height?: number }>;
          all?: Array<{ thumbnail_url?: string; duration?: number; height?: number; url?: string }>;
        };
      };
    };
    const tweet = json.tweet;
    if (!tweet) return null;
    const video = tweet.media?.videos?.[0] ?? tweet.media?.all?.[0];
    const height = typeof video?.height === "number" && video.height > 0 ? [video.height] : [];
    const screenName = tweet.author?.screen_name || handle;
    return {
      ok: true,
      title: (tweet.text || "فيديو X").replace(/https?:\/\/t\.co\/\S+/g, "").trim() || "فيديو X",
      duration: typeof video?.duration === "number" && video.duration > 0 ? video.duration : null,
      thumbnail: video?.thumbnail_url || "",
      uploader: tweet.author?.name || tweet.author?.screen_name || "",
      uploaderUrl: screenName ? `https://x.com/${screenName}` : undefined,
      platform: "X",
      resolvedUrl: url,
      heights: height,
      possiblySensitive: tweet.possibly_sensitive === true ? true : null,
    };
  }

  async function inspectViaOpenGraph(url: string): Promise<FastInspectResult | null> {
    let currentUrl = url;
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      let parsedCurrent: URL;
      try {
        parsedCurrent = new URL(currentUrl);
      } catch {
        return null;
      }
      const hopSafety = checkContentSafety({ url: currentUrl });
      if (hopSafety.blocked) {
        return {
          ok: false,
          blocked: true,
          blockReason: hopSafety.reason || INAPPROPRIATE_CONTENT_MESSAGE,
          resolvedUrl: currentUrl,
        };
      }
      if (parsedCurrent.protocol !== "https:" || !isAllowedSocialHost(parsedCurrent.hostname)) {
        return null;
      }
      res = await doFetch(currentUrl, {
        redirect: "manual",
        signal: AbortSignal.timeout(4000),
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "ar,en-US;q=0.9,en;q=0.8",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        void res.body?.cancel().catch(() => undefined);
        if (!loc) break;
        const nextUrl = new URL(loc, currentUrl);
        // Check redirect destination BEFORE checking social host allowlist so adult redirects are explicitly blocked!
        const redirectSafety = checkContentSafety({ url: nextUrl.toString(), resolvedUrl: nextUrl.toString() });
        if (redirectSafety.blocked) {
          return {
            ok: false,
            blocked: true,
            blockReason: redirectSafety.reason || INAPPROPRIATE_CONTENT_MESSAGE,
            resolvedUrl: nextUrl.toString(),
          };
        }
        if (nextUrl.protocol !== "https:" || !isAllowedSocialHost(nextUrl.hostname)) {
          break;
        }
        currentUrl = nextUrl.toString();
        continue;
      }
      break;
    }
    if (!res) return null;
    const finalUrl = currentUrl;
    if (!res.ok) {
      void res.body?.cancel().catch(() => undefined);
      return finalUrl !== url
        ? { ok: true, platform: classifyPlatformName(finalUrl), resolvedUrl: finalUrl, heights: [] }
        : null;
    }
    const html = await readHeadText(res, 180_000);
    const ogTitle = extractMetaContent(html, ["og:title", "twitter:title"]);
    const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const title = ogTitle || (titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1]) : "");
    const description = extractMetaContent(html, ["og:description", "description", "twitter:description"]);
    const thumbnail = extractMetaContent(html, ["og:image", "og:image:secure_url", "twitter:image"]);
    const durationRaw = extractMetaContent(html, ["og:video:duration", "video:duration"]);
    const durationNum = durationRaw ? Number.parseInt(durationRaw, 10) : NaN;
    const uploader = extractMetaContent(html, ["og:site_name", "author"]);
    const rating = extractMetaContent(html, ["rating"]);
    const familyFriendlyRaw = extractMetaContent(html, ["isFamilyFriendly"]).toLowerCase();
    const ageRestrictRaw = extractMetaContent(html, ["og:restrictions:age", "ya:ovs:adult"]).toLowerCase();

    const isFamilyFriendly = familyFriendlyRaw === "false" ? false : familyFriendlyRaw === "true" ? true : null;
    const ageRestricted =
      ageRestrictRaw === "true" || ageRestrictRaw.includes("18") || ageRestrictRaw.includes("21") ? true : null;

    const cleanTitle =
      title && !/^(facebook|instagram|log in|login|sign in)$/i.test(title.trim()) ? title.trim() : "";

    if (!cleanTitle && !thumbnail && finalUrl === url && isFamilyFriendly !== false && !ageRestricted && !rating) {
      return null;
    }

    return {
      ok: true,
      title: cleanTitle || undefined,
      description: description || undefined,
      thumbnail: thumbnail || "",
      duration: Number.isFinite(durationNum) && durationNum > 0 ? durationNum : null,
      uploader: uploader || "",
      platform: classifyPlatformName(finalUrl),
      resolvedUrl: finalUrl,
      heights: [],
      isFamilyFriendly,
      ageRestricted,
      rating: rating || undefined,
    };
  }

  async function fastInspectSocialUrl(rawUrl: string): Promise<FastInspectResult> {
    if (!rawUrl) return { ok: false, resolvedUrl: "" };
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { ok: false, resolvedUrl: rawUrl };
    }

    const rawSafety = checkContentSafety({ url: rawUrl });
    if (rawSafety.blocked) {
      return {
        ok: false,
        blocked: true,
        blockReason: rawSafety.reason || INAPPROPRIATE_CONTENT_MESSAGE,
        resolvedUrl: rawUrl,
      };
    }

    if (parsed.protocol !== "https:" || !isAllowedSocialHost(parsed.hostname)) {
      return { ok: false, resolvedUrl: rawUrl };
    }

    const cached = inspectCache.get(rawUrl);
    if (cached && cached.expiresAt > now()) {
      return cached.data;
    }

    const platform = classifyPlatformName(rawUrl);
    let result: FastInspectResult | null = null;
    try {
      if (platform === "YouTube") {
        result = await inspectViaYouTubeOembed(rawUrl);
      } else if (platform === "TikTok") {
        result = await inspectViaTikWm(rawUrl);
      } else if (platform === "X") {
        result = await inspectViaFxTwitter(rawUrl);
      }
      if (!result) {
        result = await inspectViaOpenGraph(rawUrl);
      }
    } catch {
      result = null;
    }

    if (result?.blocked) {
      inspectCache.set(rawUrl, { expiresAt: now() + INSPECT_CACHE_MS, data: result });
      return result;
    }

    if (result) {
      const safety = checkContentSafety({
        url: rawUrl,
        resolvedUrl: result.resolvedUrl,
        title: result.title,
        description: result.description,
        uploader: result.uploader,
        isFamilyFriendly: result.isFamilyFriendly,
        possiblySensitive: result.possiblySensitive,
        ageRestricted: result.ageRestricted,
        rating: result.rating,
      });
      if (safety.blocked) {
        const blockedResult: FastInspectResult = {
          ok: false,
          blocked: true,
          blockReason: safety.reason || INAPPROPRIATE_CONTENT_MESSAGE,
          platform: result.platform || platform,
          resolvedUrl: result.resolvedUrl || rawUrl,
        };
        inspectCache.set(rawUrl, { expiresAt: now() + INSPECT_CACHE_MS, data: blockedResult });
        return blockedResult;
      }
    }

    const finalResult: FastInspectResult = result ?? {
      ok: false,
      platform,
      resolvedUrl: rawUrl,
      heights: [],
    };
    if (finalResult.ok) {
      if (inspectCache.size > 200) {
        const oldestKey = inspectCache.keys().next().value;
        if (oldestKey) inspectCache.delete(oldestKey);
      }
      inspectCache.set(rawUrl, { expiresAt: now() + INSPECT_CACHE_MS, data: finalResult });
    }
    return finalResult;
  }

  async function listBroadcasts(): Promise<BroadcastMessage[]> {
    const docs = await store.list("broadcasts");
    const items: BroadcastMessage[] = [];
    for (const doc of docs) {
      const raw = doc.fields.payloadJson?.stringValue;
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as BroadcastMessage;
        if (parsed?.id && (parsed.title || parsed.body)) items.push(parsed);
      } catch {
        // Ignore corrupt entry
      }
    }
    items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return items.slice(0, 30);
  }

  async function getConversation(deviceId: string): Promise<DeviceConversation> {
    const doc = await store.get(`conversations/${deviceId}`);
    if (doc?.payloadJson?.stringValue) {
      try {
        const parsed = JSON.parse(doc.payloadJson.stringValue) as DeviceConversation;
        if (parsed && Array.isArray(parsed.messages)) return parsed;
      } catch {
        // Fall through
      }
    }
    return {
      deviceId,
      messages: [],
      unreadByAdmin: 0,
      unreadByUser: 0,
      lastMessageAt: "",
      lastMessagePreview: "",
    };
  }

  async function saveConversation(conv: DeviceConversation): Promise<void> {
    await store.set(`conversations/${conv.deviceId}`, {
      payloadJson: { stringValue: JSON.stringify(conv) },
      lastMessageAt: { stringValue: conv.lastMessageAt },
      unreadByAdmin: { integerValue: String(conv.unreadByAdmin) },
    });
  }

  async function listAllConversations(): Promise<DeviceConversation[]> {
    const docs = await store.list("conversations");
    const list: DeviceConversation[] = [];
    for (const doc of docs) {
      const raw = doc.fields.payloadJson?.stringValue;
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as DeviceConversation;
        if (parsed?.deviceId && Array.isArray(parsed.messages) && parsed.messages.length > 0) {
          list.push(parsed);
        }
      } catch {
        // Ignore corrupt
      }
    }
    list.sort((a, b) => Date.parse(b.lastMessageAt || "0") - Date.parse(a.lastMessageAt || "0"));
    return list;
  }

  async function listPendingSubmissions(): Promise<AdSubmissionItem[]> {
    const docs = await store.list("adSubmissions");
    const submissions: AdSubmissionItem[] = [];
    for (const doc of docs) {
      const raw = doc.fields.payloadJson?.stringValue;
      if (!raw) continue;
      try {
        const parsed = sanitizeAdSubmission(JSON.parse(raw));
        if (parsed && parsed.status === "pending") submissions.push(parsed);
      } catch {
        // Skip corrupt entry
      }
    }
    submissions.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return submissions;
  }

  async function getActivationRequest(deviceId: string): Promise<ActivationRequestRecord | null> {
    const doc = await store.get(`activationRequests/${deviceId}`);
    if (!doc?.payloadJson?.stringValue) return null;
    try {
      return sanitizeActivationRequest(JSON.parse(doc.payloadJson.stringValue));
    } catch {
      return null;
    }
  }

  async function saveActivationRequest(record: ActivationRequestRecord): Promise<void> {
    await store.set(`activationRequests/${record.deviceId}`, {
      payloadJson: { stringValue: JSON.stringify(record) },
      status: { stringValue: record.status },
      updatedAt: { stringValue: record.updatedAt },
    });
  }

  async function listAllActivationRequests(): Promise<ActivationRequestRecord[]> {
    const docs = await store.list("activationRequests");
    const list: ActivationRequestRecord[] = [];
    for (const doc of docs) {
      const raw = doc.fields.payloadJson?.stringValue;
      if (!raw) continue;
      try {
        const parsed = sanitizeActivationRequest(JSON.parse(raw));
        if (parsed) list.push(parsed);
      } catch {
        // Ignore corrupt entry
      }
    }
    const statusOrder: Record<ActivationRequestRecord["status"], number> = {
      pending: 0,
      approved: 1,
      activated: 2,
      blocked: 3,
    };
    list.sort((a, b) => {
      const diff = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
      if (diff !== 0) return diff;
      return Date.parse(b.updatedAt || "0") - Date.parse(a.updatedAt || "0");
    });
    return list;
  }

  function toPublicActivationState(
    deviceId: string,
    record: ActivationRequestRecord | null,
    adminWhatsapp: string,
  ): PublicActivationState {
    if (!record) {
      return {
        deviceId,
        status: "none",
        activated: false,
        phone: "",
        name: "",
      };
    }
    return {
      deviceId: record.deviceId,
      status: record.status,
      activated: record.status === "activated",
      phone: record.phone,
      name: record.name,
      whatsappContactUrl: buildUserToAdminWhatsAppUrl({
        adminWhatsapp,
        phone: record.phone,
        name: record.name,
        deviceId: record.deviceId,
        platform: record.platform,
      }),
      updatedAt: record.updatedAt,
    };
  }

  async function getActivationCodeRecord(code: string): Promise<ActivationCodeRecord | null> {
    const clean = normalizeActivationCodeInput(code);
    if (!clean) return null;
    const doc = await store.get(`activationCodes/${clean}`);
    if (!doc?.payloadJson?.stringValue) return null;
    try {
      return sanitizeActivationCodeRecord(JSON.parse(doc.payloadJson.stringValue));
    } catch {
      return null;
    }
  }

  async function saveActivationCodeRecord(record: ActivationCodeRecord): Promise<void> {
    await store.set(`activationCodes/${record.code}`, {
      payloadJson: { stringValue: JSON.stringify(record) },
      status: { stringValue: record.status },
      updatedAt: { stringValue: record.updatedAt },
    });
  }

  async function listAllActivationCodeRecords(): Promise<Map<string, ActivationCodeRecord>> {
    const docs = await store.list("activationCodes");
    const map = new Map<string, ActivationCodeRecord>();
    for (const doc of docs) {
      const raw = doc.fields.payloadJson?.stringValue;
      if (!raw) continue;
      try {
        const parsed = sanitizeActivationCodeRecord(JSON.parse(raw));
        if (parsed) map.set(parsed.code, parsed);
      } catch {
        // Ignore corrupt entry
      }
    }
    return map;
  }

  async function generateUniqueSixDigitCode(): Promise<string> {
    for (let i = 0; i < 12; i += 1) {
      const candidate = String(crypto.randomInt(100000, 1000000));
      const existing = await getActivationCodeRecord(candidate);
      if (!existing) return candidate;
    }
    return String(crypto.randomInt(100000, 1000000));
  }

  function safeCodeEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  }

  async function computeStats(): Promise<AdminDashboardStats> {
    const [config, devicesDocs, submissions, conversations] = await Promise.all([
      getConfigState(),
      store.list("devices"),
      listPendingSubmissions(),
      listAllConversations(),
    ]);
    const currentMs = now();
    const cutoff24h = currentMs - 24 * 60 * 60 * 1000;
    let activeDevices24h = 0;
    for (const doc of devicesDocs) {
      const seenMs = Date.parse(doc.fields.lastSeenAt?.stringValue || "");
      if (Number.isFinite(seenMs) && seenMs >= cutoff24h) {
        activeDevices24h += 1;
      }
    }
    const visibleAds = config.ads.filter((ad) => isAdCurrentlyVisible(ad, currentMs)).length;
    const pendingAdminAds = config.ads.filter((ad) => ad.approvalStatus === "pending").length;
    const unreadMessages = conversations.reduce((sum, c) => sum + Math.max(0, c.unreadByAdmin || 0), 0);
    return {
      totalDevices: devicesDocs.length,
      activeDevices24h,
      visibleAds,
      pendingAds: pendingAdminAds + submissions.length,
      unreadMessages,
    };
  }

  return async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const rawUrl = req.url || "/";
    const reqUrl = new URL(rawUrl, "http://localhost");
    const pathname = reqUrl.pathname;
    const method = req.method || "GET";

    if (method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, expo-protocol-version, expo-platform, expo-runtime-version, expo-current-update-id",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      });
      res.end();
      return;
    }

    try {
      if (pathname === "/" && method === "GET") {
        res.writeHead(302, { Location: "/app" });
        res.end();
        return;
      }

      if ((pathname === "/app" || pathname === "/app/") && (method === "GET" || method === "HEAD")) {
        const origin = getRequestOrigin(req) || "https://awwad-download-api-546679920648.europe-west2.run.app";
        const html = Buffer.from(renderAppDownloadHtml(origin), "utf8");
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Length": String(html.length),
          "Cache-Control": "public, max-age=300",
        });
        if (method === "HEAD") res.end();
        else res.end(html);
        return;
      }

      if (pathname === "/app-icon.jpg" && (method === "GET" || method === "HEAD")) {
        res.writeHead(200, {
          "Content-Type": "image/jpeg",
          "Content-Length": String(APP_ICON_JPG_BYTES.length),
          "Cache-Control": "public, max-age=86400",
          "Access-Control-Allow-Origin": "*",
        });
        if (method === "HEAD") res.end();
        else res.end(APP_ICON_JPG_BYTES);
        return;
      }

      if (pathname === "/admin" && method === "GET") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(ADMIN_WEB_HTML);
        return;
      }

      if (pathname === "/submit-ad" && method === "GET") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(SUBMIT_AD_WEB_HTML);
        return;
      }

      if (pathname === "/api/client-log" && method === "POST") {
        if (isRateLimited(req, "client-log", 30, 60 * 1000)) {
          sendJson(res, 429, { ok: false });
          return;
        }
        const body = await readJsonBody(req, 8 * 1024).catch(() => ({} as Record<string, unknown>));
        const tag = String(body.tag || "app").replace(/[\r\n\t]/g, " ").slice(0, 40);
        const step = String(body.step || "").replace(/[\r\n\t]/g, " ").slice(0, 60);
        const msg = String(body.msg || "").replace(/[\r\n\t]/g, " ").slice(0, 300);
        console.log(`[client-log] tag=${tag} step=${step} msg=${msg}`);
        sendJson(res, 200, { ok: true });
        return;
      }

      if ((pathname === "/download/latest.apk" || pathname === "/download/admin.apk") && (method === "GET" || method === "HEAD")) {
        const ua = String(req.headers["user-agent"] || "");
        if (/whatsapp|facebookexternalhit|facebot|twitterbot|telegrambot|slackbot|discordbot|linkedinbot|skypeuripreview|viber|line-poker/i.test(ua)) {
          const origin = getRequestOrigin(req) || "https://awwad-download-api-546679920648.europe-west2.run.app";
          const html = Buffer.from(renderAppDownloadHtml(origin), "utf8");
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Length": String(html.length),
            "Cache-Control": "public, max-age=300",
            Vary: "User-Agent",
          });
          if (method === "HEAD") res.end();
          else res.end(html);
          return;
        }
        if (cfg.githubOtaToken) {
          const releaseRes = await doFetch(`https://api.github.com/repos/${cfg.repo}/releases/latest`, {
            headers: {
              Authorization: `Bearer ${cfg.githubOtaToken}`,
              Accept: "application/vnd.github+json",
              "User-Agent": "AwwadDownload-CloudRun-OTA/1.0",
            },
            signal: AbortSignal.timeout(10_000),
          });
          if (releaseRes.ok) {
            const releaseData = (await releaseRes.json()) as {
              assets?: Array<{ name: string; url: string }>;
            };
            const apkAsset = (releaseData.assets || []).find((a) => a.name === "Awwad.Download.apk" || a.name.endsWith(".apk"));
            if (apkAsset) {
              const assetRes = await doFetch(apkAsset.url, {
                headers: {
                  Authorization: `Bearer ${cfg.githubOtaToken}`,
                  Accept: "application/octet-stream",
                  "User-Agent": "AwwadDownload-CloudRun-OTA/1.0",
                },
                redirect: "manual",
                signal: AbortSignal.timeout(10_000),
              });
              const signedRedirect = assetRes.headers.get("location");
              if (signedRedirect) {
                res.writeHead(302, {
                  Location: signedRedirect,
                  "Cache-Control": "no-store, no-cache, must-revalidate",
                  Pragma: "no-cache",
                  Expires: "0",
                });
                res.end();
                return;
              }
            }
          }
        }
        res.writeHead(302, {
          Location: `${githubReleaseLatest}/Awwad.Download.apk?t=${now()}`,
          "Cache-Control": "no-store, no-cache, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        });
        res.end();
        return;
      }

      if ((pathname === "/download/windows.exe" || pathname === "/download/pc.exe" || pathname === "/download/setup.exe") && (method === "GET" || method === "HEAD")) {
        const ua = String(req.headers["user-agent"] || "");
        if (/whatsapp|facebookexternalhit|facebot|twitterbot|telegrambot|slackbot|discordbot|linkedinbot|skypeuripreview|viber|line-poker/i.test(ua)) {
          const origin = getRequestOrigin(req) || "https://awwad-download-api-546679920648.europe-west2.run.app";
          const html = Buffer.from(renderWindowsDownloadHtml(origin), "utf8");
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Length": String(html.length),
            "Cache-Control": "public, max-age=300",
            Vary: "User-Agent",
          });
          if (method === "HEAD") res.end();
          else res.end(html);
          return;
        }
        if (cfg.githubOtaToken) {
          const releaseRes = await doFetch(`https://api.github.com/repos/${cfg.repo}/releases/tags/windows-pc`, {
            headers: {
              Authorization: `Bearer ${cfg.githubOtaToken}`,
              Accept: "application/vnd.github+json",
              "User-Agent": "AwwadDownload-CloudRun-OTA/1.0",
            },
            signal: AbortSignal.timeout(10_000),
          });
          if (releaseRes.ok) {
            const releaseData = (await releaseRes.json()) as {
              assets?: Array<{ name: string; url: string }>;
            };
            const assets = releaseData.assets || [];
            const exeAsset =
              assets.find((a) => a.name === "AwwadDownload-PC-Setup.exe") ||
              assets.find((a) => a.name === "AwwadDownload-PC.exe") ||
              assets.find((a) => a.name.endsWith(".exe"));
            if (exeAsset) {
              const assetRes = await doFetch(exeAsset.url, {
                headers: {
                  Authorization: `Bearer ${cfg.githubOtaToken}`,
                  Accept: "application/octet-stream",
                  "User-Agent": "AwwadDownload-CloudRun-OTA/1.0",
                },
                redirect: "manual",
                signal: AbortSignal.timeout(10_000),
              });
              const signedRedirect = assetRes.headers.get("location");
              if (signedRedirect) {
                res.writeHead(302, {
                  Location: signedRedirect,
                  "Cache-Control": "no-store, no-cache, must-revalidate",
                  Pragma: "no-cache",
                  Expires: "0",
                });
                res.end();
                return;
              }
            }
          }
        }
        res.writeHead(302, {
          Location: `https://github.com/${cfg.repo}/releases/download/windows-pc/AwwadDownload-PC-Setup.exe?t=${now()}`,
          "Cache-Control": "no-store, no-cache, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        });
        res.end();
        return;
      }

      if (pathname === "/api/desktop/updates" && method === "GET") {
        const nowMs = now();
        if (desktopManifestCache && desktopManifestCache.expiresAt > nowMs) {
          if ("missing" in desktopManifestCache) {
            sendJson(res, 404, { ok: false, error: "لا يوجد بيان تحديث متاح لبرنامج الكمبيوتر حاليًا." });
            return;
          }
          res.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store, no-cache, must-revalidate",
          });
          res.end(JSON.stringify(desktopManifestCache.payload));
          return;
        }
        try {
          let rawText = "";
          if (cfg.githubOtaToken) {
            const releaseRes = await doFetch(`https://api.github.com/repos/${cfg.repo}/releases/tags/windows-pc`, {
              headers: {
                Authorization: `Bearer ${cfg.githubOtaToken}`,
                Accept: "application/vnd.github+json",
                "User-Agent": "AwwadDownload-CloudRun-OTA/1.0",
              },
              signal: AbortSignal.timeout(10_000),
            });
            if (releaseRes.ok) {
              const releaseData = (await releaseRes.json()) as {
                assets?: Array<{ name: string; url: string }>;
              };
              const mAsset = (releaseData.assets || []).find((a) => a.name === "desktop-ota-manifest.json");
              if (mAsset) {
                const assetRes = await doFetch(mAsset.url, {
                  headers: {
                    Authorization: `Bearer ${cfg.githubOtaToken}`,
                    Accept: "application/octet-stream",
                    "User-Agent": "AwwadDownload-CloudRun-OTA/1.0",
                  },
                  signal: AbortSignal.timeout(10_000),
                });
                if (assetRes.ok) rawText = await assetRes.text();
              }
            }
          }
          if (!rawText) {
            const pubRes = await doFetch(
              `https://github.com/${cfg.repo}/releases/download/windows-pc/desktop-ota-manifest.json?t=${nowMs}`,
              {
                headers: { "User-Agent": "AwwadDownload-CloudRun-OTA/1.0", Accept: "application/json" },
                signal: AbortSignal.timeout(10_000),
              },
            );
            if (!pubRes.ok) {
              desktopManifestCache = { expiresAt: nowMs + 15_000, missing: true };
              sendJson(res, 404, { ok: false, error: "لا يوجد بيان تحديث متاح لبرنامج الكمبيوتر حاليًا." });
              return;
            }
            rawText = await pubRes.text();
          }
          const parsed = JSON.parse(rawText.replace(/^\uFEFF/, "")) as Record<string, unknown>;
          if (typeof parsed.buildId !== "string" || !parsed.buildId.trim()) {
            desktopManifestCache = { expiresAt: nowMs + 15_000, missing: true };
            sendJson(res, 404, { ok: false, error: "بيان تحديث الكمبيوتر غير صالح." });
            return;
          }
          desktopManifestCache = { expiresAt: nowMs + 30_000, payload: parsed };
          res.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store, no-cache, must-revalidate",
          });
          res.end(JSON.stringify(parsed));
          return;
        } catch {
          sendJson(res, 502, { ok: false, error: "تعذّر الوصول إلى خادم تحديثات الكمبيوتر مؤقتًا." });
          return;
        }
      }

      if (pathname === "/api/health" && method === "GET") {
        sendJson(res, 200, {
          ok: true,
          backend: "gcp-cloud-run",
          database: cfg.databaseId,
          adminConfigured: isAdminAuthConfigured(cfg.authEnv),
          privateOtaEnabled: Boolean(cfg.githubOtaToken),
          timestamp: now(),
        });
        return;
      }

      if (pathname === "/api/inspect" && method === "GET") {
        const targetUrl = (reqUrl.searchParams.get("url") || "").trim();
        const config = await getConfigState();
        if (targetUrl && !checkContentSafety({ url: targetUrl }).blocked) {
          const prePolicy = evaluateVideoPolicy({ url: targetUrl, stage: "url_only" }, config.videoPolicy);
          if (!prePolicy.allowed) {
            sendJson(res, 200, {
              ok: false,
              policyBlocked: true,
              policyReason: prePolicy.reason,
              policyType: prePolicy.policyType,
              matchedCategory: prePolicy.matchedCategory,
              matchedCategoryLabel: prePolicy.matchedCategoryLabel,
              matchedKeyword: prePolicy.matchedKeyword,
              matchedPhrase: prePolicy.matchedPhrase,
              matchedUrl: prePolicy.matchedUrl,
              platform: classifyPlatformName(targetUrl),
              resolvedUrl: targetUrl,
            });
            return;
          }
        }
        const result = await fastInspectSocialUrl(targetUrl);
        if (!result.blocked) {
          const hasMetadata = Boolean(result.title || result.description || result.uploader || result.uploaderUrl);
          const policyCheck = evaluateVideoPolicy(
            {
              url: targetUrl,
              resolvedUrl: result.resolvedUrl || targetUrl,
              uploaderUrl: result.uploaderUrl,
              title: result.title,
              description: result.description,
              uploader: result.uploader,
              duration: result.duration,
              stage: hasMetadata ? "full" : "url_only",
            },
            config.videoPolicy,
          );
          if (!policyCheck.allowed) {
            sendJson(res, 200, {
              ok: false,
              policyBlocked: true,
              policyReason: policyCheck.reason,
              policyType: policyCheck.policyType,
              matchedCategory: policyCheck.matchedCategory,
              matchedCategoryLabel: policyCheck.matchedCategoryLabel,
              matchedKeyword: policyCheck.matchedKeyword,
              matchedPhrase: policyCheck.matchedPhrase,
              matchedUrl: policyCheck.matchedUrl,
              platform: result.platform,
              resolvedUrl: result.resolvedUrl || targetUrl,
            });
            return;
          }
        }
        sendJson(res, 200, result);
        return;
      }

      if (pathname === "/api/app-config" && method === "GET") {
        const config = await getConfigState();
        const currentMs = now();
        const publicConfig: AppControlConfig = {
          ...config,
          ads: config.ads.filter((ad) => isAdCurrentlyVisible(ad, currentMs)),
        };
        sendJson(res, 200, publicConfig);
        return;
      }

      // Phone / WhatsApp Activation Gate (Public, strictly scoped to caller's deviceId — NEVER exposes codes)
      if (pathname === "/api/activation/status" && method === "GET") {
        const deviceId = sanitizeDeviceId(reqUrl.searchParams.get("deviceId"));
        const config = await getConfigState();
        const gate = config.activationGate;
        if (!deviceId) {
          sendJson(res, 200, {
            ok: true,
            enabled: gate.enabled,
            adminWhatsapp: gate.adminWhatsapp,
            message: gate.message,
            state: toPublicActivationState("", null, gate.adminWhatsapp),
          });
          return;
        }
        const record = await getActivationRequest(deviceId);
        sendJson(res, 200, {
          ok: true,
          enabled: gate.enabled,
          adminWhatsapp: gate.adminWhatsapp,
          message: gate.message,
          state: toPublicActivationState(deviceId, record, gate.adminWhatsapp),
        });
        return;
      }

      if (pathname === "/api/activation/request" && method === "POST") {
        if (isRateLimited(req, "act-req", 12, 10 * 60 * 1000)) {
          sendJson(res, 429, { error: "تم إرسال عدة طلبات مؤخرًا، يرجى الانتظار قليلًا." });
          return;
        }
        const body = await readJsonBody(req, 8 * 1024);
        const deviceId = sanitizeDeviceId(body.deviceId);
        const phone = sanitizeActivationPhoneDisplay(body.phone);
        const normalizedPhone = normalizePhoneForWhatsApp(phone);
        const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
        const platform = typeof body.platform === "string" ? body.platform.trim().slice(0, 24) : "android";

        if (!deviceId) {
          sendJson(res, 400, { error: "تعذّر التعرّف على رقم الجهاز، أعد فتح التطبيق وحاول مجددًا." });
          return;
        }
        if (!phone || !normalizedPhone) {
          sendJson(res, 400, { error: "أدخل رقم هاتف صحيحًا مع رمز الدولة أو رقم جوال كامل." });
          return;
        }

        const config = await getConfigState();
        const existing = await getActivationRequest(deviceId);
        const nowIso = new Date(now()).toISOString();

        if (existing?.status === "blocked") {
          sendJson(res, 403, {
            error: "تم إيقاف هذا الجهاز من التحميل بواسطة الإدارة.",
            state: toPublicActivationState(deviceId, existing, config.activationGate.adminWhatsapp),
          });
          return;
        }

        if (existing?.status === "activated") {
          sendJson(res, 200, {
            ok: true,
            alreadyActivated: true,
            state: toPublicActivationState(deviceId, existing, config.activationGate.adminWhatsapp),
          });
          return;
        }

        const keepApproved = existing?.status === "approved" && existing.normalizedPhone === normalizedPhone;
        const record: ActivationRequestRecord = {
          deviceId,
          phone,
          normalizedPhone,
          name: name || existing?.name || "",
          platform: platform || existing?.platform || "android",
          status: keepApproved ? "approved" : "pending",
          ...(keepApproved && existing?.activationCode ? { activationCode: existing.activationCode } : {}),
          createdAt: existing?.createdAt || nowIso,
          updatedAt: nowIso,
          ...(keepApproved && existing?.approvedAt ? { approvedAt: existing.approvedAt } : {}),
        };
        await saveActivationRequest(record);
        const publicState = toPublicActivationState(deviceId, record, config.activationGate.adminWhatsapp);
        sendJson(res, 200, {
          ok: true,
          state: publicState,
          whatsappContactUrl: publicState.whatsappContactUrl,
        });
        return;
      }

      if (pathname === "/api/activation/verify" && method === "POST") {
        if (isRateLimited(req, "act-verify", 15, 10 * 60 * 1000)) {
          sendJson(res, 429, { error: "تم تجاوز عدد محاولات إدخال الكود مؤقتًا، انتظر قليلًا ثم حاول مجددًا." });
          return;
        }
        const body = await readJsonBody(req, 8 * 1024);
        const deviceId = sanitizeDeviceId(body.deviceId);
        const code = normalizeActivationCodeInput(body.code);
        if (!deviceId || !code) {
          sendJson(res, 400, { error: "أدخل كود التفعيل المرسل إليك على واتساب." });
          return;
        }
        const config = await getConfigState();
        const existing = await getActivationRequest(deviceId);
        const effectivePlatform = existing?.platform
          ? normalizeActivationPlatform(existing.platform)
          : normalizeActivationPlatform(body.platform);

        if (existing?.status === "blocked") {
          sendJson(res, 403, { error: "تم إيقاف هذا الجهاز من التحميل بواسطة الإدارة." });
          return;
        }
        if (existing?.status === "activated") {
          sendJson(res, 200, {
            ok: true,
            activated: true,
            state: toPublicActivationState(deviceId, existing, config.activationGate.adminWhatsapp),
          });
          return;
        }

        const nowIso = new Date(now()).toISOString();
        const sharedCode = await getActivationCodeRecord(code);
        const matchesDirect =
          existing?.status === "approved" &&
          Boolean(existing.activationCode) &&
          safeCodeEqual(code, existing.activationCode!);

        if (matchesDirect && existing) {
          const scope = sharedCode?.allowedPlatforms ?? existing.allowedPlatforms ?? "both";
          if (!isPlatformAllowedForCode(scope, effectivePlatform)) {
            sendJson(res, 403, {
              error: scope === "android" ? "هذا الكود مخصّص للجوال فقط." : "هذا الكود مخصّص للكمبيوتر فقط.",
            });
            return;
          }
          if (sharedCode && sharedCode.status === "revoked") {
            sendJson(res, 401, { error: "تم إلغاء هذا الكود من قِبل الإدارة، اطلب كودًا جديدًا." });
            return;
          }
          let usedDevicesCount = 1;
          let maxDevices = sharedCode?.maxDevices ?? existing.maxDevices ?? 1;
          if (sharedCode) {
            const alreadyLinked = sharedCode.activatedDevices.some((d) => d.deviceId === deviceId);
            if (!alreadyLinked && sharedCode.activatedDevices.length >= sharedCode.maxDevices) {
              sendJson(res, 403, {
                error: `تم استخدام هذا الكود على الحد الأقصى من الأجهزة المسموح بها (${sharedCode.maxDevices}).`,
              });
              return;
            }
            const nextDevices = alreadyLinked
              ? sharedCode.activatedDevices
              : [...sharedCode.activatedDevices, { deviceId, platform: effectivePlatform, activatedAt: nowIso }];
            await saveActivationCodeRecord({
              ...sharedCode,
              activatedDevices: nextDevices,
              updatedAt: nowIso,
            });
            usedDevicesCount = nextDevices.length;
            maxDevices = sharedCode.maxDevices;
          }
          const updated: ActivationRequestRecord = {
            ...existing,
            platform: effectivePlatform,
            status: "activated",
            maxDevices,
            allowedPlatforms: scope,
            activatedAt: nowIso,
            updatedAt: nowIso,
          };
          await saveActivationRequest(updated);
          sendJson(res, 200, {
            ok: true,
            activated: true,
            usedDevicesCount,
            maxDevices,
            state: toPublicActivationState(deviceId, updated, config.activationGate.adminWhatsapp),
          });
          return;
        }

        // Cross-device redemption using a shared multi-device code
        if (sharedCode && sharedCode.status === "active" && safeCodeEqual(code, sharedCode.code)) {
          if (!isPlatformAllowedForCode(sharedCode.allowedPlatforms, effectivePlatform)) {
            sendJson(res, 403, {
              error:
                sharedCode.allowedPlatforms === "android"
                  ? "هذا الكود مخصّص للجوال فقط."
                  : "هذا الكود مخصّص للكمبيوتر فقط.",
            });
            return;
          }
          const alreadyLinked = sharedCode.activatedDevices.some((d) => d.deviceId === deviceId);
          if (!alreadyLinked && sharedCode.activatedDevices.length >= sharedCode.maxDevices) {
            sendJson(res, 403, {
              error: `تم استخدام هذا الكود على الحد الأقصى من الأجهزة المسموح بها (${sharedCode.maxDevices}).`,
            });
            return;
          }
          const nextDevices = alreadyLinked
            ? sharedCode.activatedDevices
            : [...sharedCode.activatedDevices, { deviceId, platform: effectivePlatform, activatedAt: nowIso }];
          await saveActivationCodeRecord({
            ...sharedCode,
            activatedDevices: nextDevices,
            updatedAt: nowIso,
          });
          const updated: ActivationRequestRecord = {
            deviceId,
            phone: existing?.phone || sharedCode.ownerPhone,
            normalizedPhone: existing?.normalizedPhone || sharedCode.normalizedPhone,
            name: existing?.name || sharedCode.ownerName,
            platform: effectivePlatform,
            status: "activated",
            activationCode: sharedCode.code,
            maxDevices: sharedCode.maxDevices,
            allowedPlatforms: sharedCode.allowedPlatforms,
            createdAt: existing?.createdAt || nowIso,
            approvedAt: existing?.approvedAt || sharedCode.createdAt || nowIso,
            activatedAt: nowIso,
            updatedAt: nowIso,
          };
          await saveActivationRequest(updated);
          sendJson(res, 200, {
            ok: true,
            activated: true,
            usedDevicesCount: nextDevices.length,
            maxDevices: sharedCode.maxDevices,
            state: toPublicActivationState(deviceId, updated, config.activationGate.adminWhatsapp),
          });
          return;
        }

        if (!existing) {
          sendJson(res, 401, { error: "كود التفعيل غير صحيح أو غير مفعّل. تأكد من الكود أو سجّل رقم هاتفك أولًا." });
          return;
        }
        if (existing.status !== "approved" || !existing.activationCode) {
          sendJson(res, 400, { error: "طلبك ما زال بانتظار موافقة الإدارة وإرسال الكود عبر واتساب." });
          return;
        }
        sendJson(res, 401, { error: "كود التفعيل غير صحيح. تأكد من الكود المرسل إليك على واتساب." });
        return;
      }

      // Anonymous Device Registration (internal deviceId only — no name, no email, no login)
      if (pathname === "/api/devices/register" && method === "POST") {
        if (isRateLimited(req, "device-reg", 60, 60 * 1000)) {
          sendJson(res, 429, { error: "طلبات كثيرة، حاول بعد قليل" });
          return;
        }
        const body = await readJsonBody(req, 8 * 1024);
        const deviceId = sanitizeDeviceId(body.deviceId);
        if (!deviceId) {
          sendJson(res, 400, { error: "رقم الجهاز غير صالح" });
          return;
        }
        const platform = String(body.platform || "android").slice(0, 24);
        const appVersion = String(body.appVersion || "2.0.0").slice(0, 32);
        const existing = await store.get(`devices/${deviceId}`);
        const nowIso = new Date(now()).toISOString();
        await store.set(`devices/${deviceId}`, {
          deviceId: { stringValue: deviceId },
          platform: { stringValue: platform },
          appVersion: { stringValue: appVersion },
          firstSeenAt: { stringValue: existing?.firstSeenAt?.stringValue || nowIso },
          lastSeenAt: { stringValue: nowIso },
        });
        sendJson(res, 200, { ok: true, deviceId, lastSeenAt: nowIso });
        return;
      }

      // Public Broadcasts
      if (pathname === "/api/broadcasts" && method === "GET") {
        const broadcasts = await listBroadcasts();
        sendJson(res, 200, { ok: true, broadcasts });
        return;
      }

      // Device-to-Admin Inbox (Public, strictly scoped to caller's deviceId)
      if (pathname === "/api/messages" && method === "GET") {
        const deviceId = sanitizeDeviceId(reqUrl.searchParams.get("deviceId"));
        if (!deviceId) {
          sendJson(res, 400, { error: "رقم الجهاز مطلوب" });
          return;
        }
        const conv = await getConversation(deviceId);
        sendJson(res, 200, { ok: true, conversation: conv });
        return;
      }

      if (pathname === "/api/messages" && method === "POST") {
        if (isRateLimited(req, "user-msg", 20, 10 * 60 * 1000)) {
          sendJson(res, 429, { error: "تم إرسال عدة رسائل مؤخرًا، انتظر قليلًا." });
          return;
        }
        const body = await readJsonBody(req, 16 * 1024);
        const deviceId = sanitizeDeviceId(body.deviceId);
        const text = typeof body.text === "string" ? body.text.trim().slice(0, 1000) : "";
        if (!deviceId || !text) {
          sendJson(res, 400, { error: "يرجى كتابة الرسالة قبل الإرسال." });
          return;
        }
        const nowIso = new Date(now()).toISOString();
        const conv = await getConversation(deviceId);
        const msg: DeviceChatMessage = {
          id: `msg-${now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
          sender: "user",
          text,
          createdAt: nowIso,
        };
        const updated: DeviceConversation = {
          deviceId,
          messages: [...conv.messages, msg].slice(-100),
          unreadByAdmin: (conv.unreadByAdmin || 0) + 1,
          unreadByUser: conv.unreadByUser || 0,
          lastMessageAt: nowIso,
          lastMessagePreview: text.slice(0, 80),
        };
        await saveConversation(updated);
        // Also touch device lastSeenAt
        const existingDev = await store.get(`devices/${deviceId}`);
        await store.set(`devices/${deviceId}`, {
          deviceId: { stringValue: deviceId },
          platform: { stringValue: existingDev?.platform?.stringValue || "android" },
          appVersion: { stringValue: existingDev?.appVersion?.stringValue || "2.0.0" },
          firstSeenAt: { stringValue: existingDev?.firstSeenAt?.stringValue || nowIso },
          lastSeenAt: { stringValue: nowIso },
        });
        sendJson(res, 200, { ok: true, message: msg, conversation: updated });
        return;
      }

      if (pathname === "/api/messages/read" && method === "POST") {
        const body = await readJsonBody(req, 8 * 1024);
        const deviceId = sanitizeDeviceId(body.deviceId);
        if (!deviceId) {
          sendJson(res, 400, { error: "رقم الجهاز غير صالح" });
          return;
        }
        const conv = await getConversation(deviceId);
        if (conv.unreadByUser > 0) {
          await saveConversation({ ...conv, unreadByUser: 0 });
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      // Public Ad Uploads & Submissions
      if (pathname === "/api/ads/upload-media" && method === "POST") {
        if (isRateLimited(req, "pub-upload", 12, 10 * 60 * 1000)) {
          sendJson(res, 429, { error: "تم تجاوز الحد المسموح للرفع مؤقتًا، حاول بعد دقائق." });
          return;
        }
        const body = await readJsonBody(req, 30 * 1024 * 1024);
        const rawName = typeof body.filename === "string" ? body.filename : "banner.jpg";
        const cleanB64 = (typeof body.dataBase64 === "string" ? body.dataBase64 : "").trim().replace(/^data:[^;]+;base64,/, "");
        if (!cleanB64) {
          sendJson(res, 400, { error: "لا توجد بيانات للملف" });
          return;
        }
        const stored = await storeMediaBuffer(req, rawName, Buffer.from(cleanB64, "base64"));
        if (!stored.ok) {
          sendJson(res, 400, { error: stored.error });
          return;
        }
        sendJson(res, 200, stored);
        return;
      }

      if (pathname === "/api/ads/upload-binary" && method === "POST") {
        if (isRateLimited(req, "pub-upload", 12, 10 * 60 * 1000)) {
          sendJson(res, 429, { error: "تم تجاوز الحد المسموح للرفع مؤقتًا، حاول بعد دقائق." });
          return;
        }
        const rawName = String(reqUrl.searchParams.get("filename") || req.headers["x-filename"] || "banner.jpg");
        const buf = await readRawBody(req, MAX_UPLOAD_BYTES);
        const stored = await storeMediaBuffer(req, rawName, buf);
        if (!stored.ok) {
          sendJson(res, 400, { error: stored.error });
          return;
        }
        sendJson(res, 200, stored);
        return;
      }

      if (pathname === "/api/ads/submit" && method === "POST") {
        if (isRateLimited(req, "pub-submit", 8, 10 * 60 * 1000)) {
          sendJson(res, 429, { error: "تم إرسال عدة طلبات مؤخرًا، يرجى الانتظار قليلًا ثم المحاولة." });
          return;
        }
        const body = await readJsonBody(req);
        const id = `REQ-${now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
        const submission = sanitizeAdSubmission({
          ...body,
          id,
          status: "pending",
          createdAt: new Date(now()).toISOString(),
        });
        if (!submission) {
          sendJson(res, 400, { error: "أدخل عنوان الإعلان أولًا." });
          return;
        }
        const safety = checkContentSafety({
          url: submission.targetUrl,
          title: submission.title,
          description: `${submission.subtitle} ${submission.fullDescription}`,
          uploader: submission.advertiserName,
        });
        if (safety.blocked) {
          sendJson(res, 400, { error: safety.reason || INAPPROPRIATE_CONTENT_MESSAGE, blocked: true });
          return;
        }
        await store.set(`adSubmissions/${submission.id}`, {
          payloadJson: { stringValue: JSON.stringify(submission) },
          status: { stringValue: "pending" },
          createdAt: { stringValue: submission.createdAt },
        });
        sendJson(res, 200, { ok: true, submission });
        return;
      }

      if (pathname.startsWith("/api/ad-click/") && method === "POST") {
        const id = decodeURIComponent(pathname.slice("/api/ad-click/".length));
        const config = await getConfigState();
        const updatedAds = config.ads.map((ad) =>
          ad.id === id ? { ...ad, clicks: ad.clicks + 1 } : ad,
        );
        await saveConfigState({ ...config, ads: updatedAds });
        sendJson(res, 200, { ok: true });
        return;
      }

      // ============================
      // ADMIN LOGIN (Email + Password from Server Env Vars ONLY)
      // ============================
      if (pathname === "/api/admin/login" && method === "POST") {
        if (!isAdminAuthConfigured(cfg.authEnv)) {
          sendJson(res, 503, { error: "بيانات دخول المسؤول غير مضبوطة على السيرفر" });
          return;
        }
        const body = await readJsonBody(req, 8 * 1024);
        const email = typeof body.email === "string" ? body.email.trim() : "";
        const password = typeof body.password === "string" ? body.password : "";
        const limitKey = `${getClientIp(req)}:${email.toLowerCase() || "any"}`;

        const attemptStatus = loginLimiter.check(limitKey, now());
        if (!attemptStatus.allowed) {
          sendJson(
            res,
            429,
            {
              error: `تم إيقاف محاولات الدخول مؤقتًا بسبب تكرار الخطأ. حاول بعد ${Math.ceil(attemptStatus.retryAfterSeconds / 60)} دقيقة.`,
              retryAfterSeconds: attemptStatus.retryAfterSeconds,
            },
            { "Retry-After": String(attemptStatus.retryAfterSeconds) },
          );
          return;
        }

        if (!verifyAdminCredentials(email, password, cfg.authEnv)) {
          const failure = loginLimiter.recordFailure(limitKey, now());
          if (failure.locked) {
            sendJson(
              res,
              429,
              {
                error: `تم تجاوز الحد المسموح لمحاولات الدخول الخاطئة. حاول بعد ${Math.ceil(failure.retryAfterSeconds / 60)} دقيقة.`,
                retryAfterSeconds: failure.retryAfterSeconds,
              },
              { "Retry-After": String(failure.retryAfterSeconds) },
            );
            return;
          }
          sendJson(res, 401, {
            error: `البريد الإلكتروني أو كلمة المرور غير صحيحة (متبقي ${failure.remainingAttempts} محاولات).`,
            remainingAttempts: failure.remainingAttempts,
          });
          return;
        }

        loginLimiter.reset(limitKey);
        const issued = issueAdminJwt(cfg.authEnv.adminEmail, cfg.authEnv.tokenSecret, cfg.authEnv.tokenTtlSeconds, now());
        const config = await getConfigState();
        sendJson(res, 200, {
          ok: true,
          token: issued.token,
          expiresAt: issued.expiresAt,
          email: cfg.authEnv.adminEmail.trim().toLowerCase(),
          config,
        });
        return;
      }

      // ============================
      // ALL /api/admin/* ROUTES BELOW REQUIRE VALID SIGNED ADMIN JWT
      // ============================
      if (pathname.startsWith("/api/admin/")) {
        const auth = requireAdminAuth(req, res);
        if (!auth.ok) return;

        if (pathname === "/api/admin/me" && method === "GET") {
          sendJson(res, 200, { ok: true, email: auth.email, exp: auth.exp });
          return;
        }

        if (pathname === "/api/admin/stats" && method === "GET") {
          const stats = await computeStats();
          sendJson(res, 200, { ok: true, stats });
          return;
        }

        if (pathname === "/api/admin/state" && method === "GET") {
          const config = await getConfigState();
          sendJson(res, 200, config);
          return;
        }

        if (pathname === "/api/admin/state" && method === "PUT") {
          const body = await readJsonBody(req);
          const existing = await getConfigState();
          const bodyRec = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
          const bodyVp =
            typeof bodyRec.videoPolicy === "object" && bodyRec.videoPolicy !== null && !Array.isArray(bodyRec.videoPolicy)
              ? (bodyRec.videoPolicy as Record<string, unknown>)
              : {};
          const bodyAg =
            typeof bodyRec.activationGate === "object" && bodyRec.activationGate !== null && !Array.isArray(bodyRec.activationGate)
              ? (bodyRec.activationGate as Record<string, unknown>)
              : {};
          const merged = normalizeAppControlConfig({
            ...existing,
            ...bodyRec,
            videoPolicy: {
              ...existing.videoPolicy,
              ...bodyVp,
              categories: {
                ...existing.videoPolicy.categories,
                ...(typeof bodyVp.categories === "object" && bodyVp.categories !== null && !Array.isArray(bodyVp.categories)
                  ? (bodyVp.categories as Record<string, unknown>)
                  : {}),
              },
            },
            activationGate: {
              ...existing.activationGate,
              ...bodyAg,
            },
          });
          const saved = await saveConfigState(merged);
          sendJson(res, 200, saved);
          return;
        }

        if (pathname === "/api/admin/video-policy" && method === "PUT") {
          const body = await readJsonBody(req);
          const config = await getConfigState();
          const bodyRec = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
          const nextPolicy = normalizeVideoDownloadPolicy({
            ...config.videoPolicy,
            ...bodyRec,
            categories: {
              ...config.videoPolicy.categories,
              ...(typeof bodyRec.categories === "object" && bodyRec.categories !== null && !Array.isArray(bodyRec.categories)
                ? (bodyRec.categories as Record<string, unknown>)
                : {}),
            },
          });
          const saved = await saveConfigState({
            ...config,
            videoPolicy: nextPolicy,
          });
          sendJson(res, 200, { ok: true, videoPolicy: saved.videoPolicy, config: saved });
          return;
        }

        if (pathname === "/api/admin/activation-gate" && method === "PUT") {
          const body = await readJsonBody(req);
          const config = await getConfigState();
          const bodyRec = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
          const nextGate = normalizeActivationGateConfig({
            ...config.activationGate,
            ...bodyRec,
          });
          const saved = await saveConfigState({
            ...config,
            activationGate: nextGate,
          });
          sendJson(res, 200, { ok: true, activationGate: saved.activationGate, config: saved });
          return;
        }

        if (pathname === "/api/admin/activations" && method === "GET") {
          const [config, requests, codeMap] = await Promise.all([
            getConfigState(),
            listAllActivationRequests(),
            listAllActivationCodeRecords(),
          ]);
          const platformQuery = normalizeAdminListFilter(reqUrl.searchParams.get("platform") || "all");
          const filtered =
            platformQuery === "all"
              ? requests
              : requests.filter((item) => normalizeActivationPlatform(item.platform) === platformQuery);
          const enriched = filtered.map((item) => {
            const codeRec = item.activationCode ? codeMap.get(item.activationCode) : undefined;
            const maxDevices = codeRec?.maxDevices ?? item.maxDevices ?? 1;
            const allowedPlatforms = codeRec?.allowedPlatforms ?? item.allowedPlatforms ?? "both";
            const usedDevicesCount = codeRec
              ? codeRec.activatedDevices.length
              : item.status === "activated"
                ? 1
                : 0;
            return {
              ...item,
              maxDevices,
              allowedPlatforms,
              usedDevicesCount,
              whatsappSendUrl: item.activationCode
                ? buildAdminToUserCodeWhatsAppUrl({
                    userPhone: item.normalizedPhone || item.phone,
                    code: item.activationCode,
                    name: item.name,
                    deviceId: item.deviceId,
                    maxDevices,
                    allowedPlatforms,
                  })
                : "",
            };
          });
          sendJson(res, 200, {
            ok: true,
            gate: config.activationGate,
            requests: enriched,
            pendingCount: requests.filter((r) => r.status === "pending").length,
          });
          return;
        }

        if (pathname.startsWith("/api/admin/activations/") && pathname.endsWith("/approve") && method === "POST") {
          const rawId = decodeURIComponent(pathname.slice("/api/admin/activations/".length, -"/approve".length));
          const deviceId = sanitizeDeviceId(rawId);
          const existing = deviceId ? await getActivationRequest(deviceId) : null;
          if (!existing) {
            sendJson(res, 404, { error: "طلب التفعيل غير موجود" });
            return;
          }
          const body = await readJsonBody(req, 8 * 1024).catch(() => ({} as Record<string, unknown>));
          const bodyRec =
            typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
          const config = await getConfigState();
          const maxDevices = clampMaxDevices(bodyRec.maxDevices ?? config.activationGate.maxDevicesPerCode);
          const allowedPlatforms = normalizeAllowedPlatforms(
            bodyRec.allowedPlatforms ?? config.activationGate.allowedPlatforms,
          );
          const nowIso = new Date(now()).toISOString();

          // Revoke old code record if this device is receiving a fresh/renewed code
          if (existing.activationCode) {
            const oldCodeRec = await getActivationCodeRecord(existing.activationCode);
            if (oldCodeRec && oldCodeRec.status === "active") {
              await saveActivationCodeRecord({
                ...oldCodeRec,
                status: "revoked",
                updatedAt: nowIso,
              });
            }
          }

          const code = await generateUniqueSixDigitCode();
          const codeRec: ActivationCodeRecord = {
            code,
            ownerPhone: existing.phone,
            normalizedPhone: existing.normalizedPhone,
            ownerName: existing.name,
            maxDevices,
            allowedPlatforms,
            activatedDevices: [],
            status: "active",
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          await saveActivationCodeRecord(codeRec);

          const updated: ActivationRequestRecord = {
            ...existing,
            status: "approved",
            activationCode: code,
            maxDevices,
            allowedPlatforms,
            approvedAt: nowIso,
            updatedAt: nowIso,
          };
          await saveActivationRequest(updated);
          const whatsappSendUrl = buildAdminToUserCodeWhatsAppUrl({
            userPhone: updated.normalizedPhone || updated.phone,
            code,
            name: updated.name,
            deviceId: updated.deviceId,
            maxDevices,
            allowedPlatforms,
          });
          sendJson(res, 200, {
            ok: true,
            request: { ...updated, usedDevicesCount: 0, whatsappSendUrl },
            activationCode: code,
            maxDevices,
            allowedPlatforms,
            whatsappSendUrl,
          });
          return;
        }

        if (pathname.startsWith("/api/admin/activations/") && pathname.endsWith("/activate-direct") && method === "POST") {
          const rawId = decodeURIComponent(pathname.slice("/api/admin/activations/".length, -"/activate-direct".length));
          const deviceId = sanitizeDeviceId(rawId);
          const existing = deviceId ? await getActivationRequest(deviceId) : null;
          if (!existing) {
            sendJson(res, 404, { error: "طلب التفعيل غير موجود" });
            return;
          }
          const nowIso = new Date(now()).toISOString();
          const updated: ActivationRequestRecord = {
            ...existing,
            status: "activated",
            approvedAt: existing.approvedAt || nowIso,
            activatedAt: nowIso,
            updatedAt: nowIso,
          };
          await saveActivationRequest(updated);
          sendJson(res, 200, { ok: true, request: updated });
          return;
        }

        if (pathname.startsWith("/api/admin/activations/") && pathname.endsWith("/block") && method === "POST") {
          const rawId = decodeURIComponent(pathname.slice("/api/admin/activations/".length, -"/block".length));
          const deviceId = sanitizeDeviceId(rawId);
          const existing = deviceId ? await getActivationRequest(deviceId) : null;
          if (!existing) {
            sendJson(res, 404, { error: "طلب التفعيل غير موجود" });
            return;
          }
          const nowIso = new Date(now()).toISOString();
          const updated: ActivationRequestRecord = {
            ...existing,
            status: "blocked",
            activationCode: undefined,
            updatedAt: nowIso,
          };
          await saveActivationRequest(updated);
          sendJson(res, 200, { ok: true, request: updated });
          return;
        }

        if (pathname.startsWith("/api/admin/activations/") && method === "DELETE") {
          const rawId = decodeURIComponent(pathname.slice("/api/admin/activations/".length));
          const deviceId = sanitizeDeviceId(rawId);
          if (!deviceId) {
            sendJson(res, 400, { error: "رقم الجهاز غير صالح" });
            return;
          }
          const existing = await getActivationRequest(deviceId);
          if (existing?.activationCode) {
            const codeRec = await getActivationCodeRecord(existing.activationCode);
            if (codeRec) {
              const nextDevices = codeRec.activatedDevices.filter((d) => d.deviceId !== deviceId);
              if (nextDevices.length !== codeRec.activatedDevices.length) {
                await saveActivationCodeRecord({
                  ...codeRec,
                  activatedDevices: nextDevices,
                  updatedAt: new Date(now()).toISOString(),
                });
              }
            }
          }
          await store.delete(`activationRequests/${deviceId}`);
          sendJson(res, 200, { ok: true });
          return;
        }

        // Create Ad -> ALWAYS starts pending & inactive until Admin clicks "اعتماد ونشر"
        if (pathname === "/api/admin/ads" && method === "POST") {
          const body = await readJsonBody(req);
          const durationDays = body.permanent === true ? null : clampDurationDays(body.durationDays, 7);
          const candidate = sanitizeAdBanner({
            ...body,
            id: typeof body.id === "string" && body.id.trim() ? body.id.trim() : `ad-${now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
            approvalStatus: "pending",
            isActive: false,
            durationDays,
            startsAt: "",
            expiresAt: "",
          });
          if (!candidate) {
            sendJson(res, 400, { error: "أدخل عنوان الإعلان أولًا." });
            return;
          }
          const config = await getConfigState();
          const saved = await saveConfigState({
            ...config,
            ads: [candidate, ...config.ads.filter((a) => a.id !== candidate.id)],
          });
          sendJson(res, 201, { ok: true, ad: candidate, config: saved });
          return;
        }

        // Approve & Publish Ad ("اعتماد ونشر")
        if (pathname.startsWith("/api/admin/ads/") && pathname.endsWith("/approve") && method === "POST") {
          const adId = decodeURIComponent(pathname.slice("/api/admin/ads/".length, -"/approve".length));
          const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>));
          const config = await getConfigState();
          const existing = config.ads.find((a) => a.id === adId);
          if (!existing) {
            sendJson(res, 404, { error: "الإعلان غير موجود" });
            return;
          }
          const currentMs = now();
          const permanent = body.permanent === true || (body.durationDays === null && existing.durationDays === null);
          const days = permanent ? null : (body.durationDays !== undefined ? clampDurationDays(body.durationDays, 7) : (existing.durationDays ?? 7));
          const approvedAd: AdBannerItem = {
            ...existing,
            approvalStatus: "approved",
            isActive: true,
            durationDays: days,
            startsAt: new Date(currentMs).toISOString(),
            expiresAt: days ? computeExpiresAtIso(days, currentMs) : "",
          };
          const saved = await saveConfigState({
            ...config,
            ads: config.ads.map((a) => (a.id === adId ? approvedAd : a)),
          });
          sendJson(res, 200, { ok: true, ad: approvedAd, config: saved });
          return;
        }

        // Toggle Ad Active/Inactive
        if (pathname.startsWith("/api/admin/ads/") && pathname.endsWith("/toggle") && method === "POST") {
          const adId = decodeURIComponent(pathname.slice("/api/admin/ads/".length, -"/toggle".length));
          const body = await readJsonBody(req).catch(() => ({} as Record<string, unknown>));
          const config = await getConfigState();
          const existing = config.ads.find((a) => a.id === adId);
          if (!existing) {
            sendJson(res, 404, { error: "الإعلان غير موجود" });
            return;
          }
          if (existing.approvalStatus === "pending") {
            sendJson(res, 400, { error: "يجب اعتماد ونشر الإعلان أولًا قبل تفعيله." });
            return;
          }
          const nextActive = typeof body.isActive === "boolean" ? body.isActive : !existing.isActive;
          const updatedAd: AdBannerItem = { ...existing, isActive: nextActive };
          const saved = await saveConfigState({
            ...config,
            ads: config.ads.map((a) => (a.id === adId ? updatedAd : a)),
          });
          sendJson(res, 200, { ok: true, ad: updatedAd, config: saved });
          return;
        }

        // Edit or Delete single Ad
        if (pathname.startsWith("/api/admin/ads/") && method === "PUT") {
          const adId = decodeURIComponent(pathname.slice("/api/admin/ads/".length));
          const body = await readJsonBody(req);
          const config = await getConfigState();
          const existing = config.ads.find((a) => a.id === adId);
          if (!existing) {
            sendJson(res, 404, { error: "الإعلان غير موجود" });
            return;
          }
          const approvalStatus = existing.approvalStatus === "pending" ? "pending" : "approved";
          const permanent = body.permanent === true;
          const durationDays =
            body.durationDays !== undefined || body.permanent !== undefined
              ? (permanent ? null : clampDurationDays(body.durationDays, existing.durationDays ?? 7))
              : (existing.durationDays ?? null);
          const startsAt = approvalStatus === "approved" ? (existing.startsAt || new Date(now()).toISOString()) : "";
          const expiresAt =
            approvalStatus === "approved"
              ? (durationDays ? computeExpiresAtIso(durationDays, now()) : "")
              : "";
          const sanitized = sanitizeAdBanner({
            ...existing,
            ...body,
            id: adId,
            approvalStatus,
            isActive: approvalStatus === "pending" ? false : (typeof body.isActive === "boolean" ? body.isActive : existing.isActive),
            clicks: existing.clicks,
            durationDays,
            startsAt,
            expiresAt,
          });
          if (!sanitized) {
            sendJson(res, 400, { error: "بيانات الإعلان غير صالحة" });
            return;
          }
          const saved = await saveConfigState({
            ...config,
            ads: config.ads.map((a) => (a.id === adId ? sanitized : a)),
          });
          sendJson(res, 200, { ok: true, ad: sanitized, config: saved });
          return;
        }

        if (pathname.startsWith("/api/admin/ads/") && method === "DELETE") {
          const adId = decodeURIComponent(pathname.slice("/api/admin/ads/".length));
          const config = await getConfigState();
          const saved = await saveConfigState({
            ...config,
            ads: config.ads.filter((a) => a.id !== adId),
          });
          sendJson(res, 200, { ok: true, config: saved });
          return;
        }

        // General Broadcasts
        if (pathname === "/api/admin/broadcasts" && method === "POST") {
          const body = await readJsonBody(req, 16 * 1024);
          const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
          const textBody = typeof body.body === "string" ? body.body.trim().slice(0, 1000) : "";
          if (!title && !textBody) {
            sendJson(res, 400, { error: "أدخل عنوان أو نص الرسالة العامة." });
            return;
          }
          const broadcast: BroadcastMessage = {
            id: `bc-${now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
            title: title || "رسالة من إدارة التطبيق",
            body: textBody || title,
            createdAt: new Date(now()).toISOString(),
          };
          await store.set(`broadcasts/${broadcast.id}`, {
            payloadJson: { stringValue: JSON.stringify(broadcast) },
            createdAt: { stringValue: broadcast.createdAt },
          });
          sendJson(res, 201, { ok: true, broadcast });
          return;
        }

        if (pathname.startsWith("/api/admin/broadcasts/") && method === "DELETE") {
          const bcId = decodeURIComponent(pathname.slice("/api/admin/broadcasts/".length)).replace(/[^a-zA-Z0-9_-]/g, "");
          if (!bcId) {
            sendJson(res, 400, { error: "معرّف الرسالة غير صالح" });
            return;
          }
          await store.delete(`broadcasts/${bcId}`);
          sendJson(res, 200, { ok: true });
          return;
        }

        // Admin Inbox Conversations & Replies
        if (pathname === "/api/admin/messages" && method === "GET") {
          const conversations = await listAllConversations();
          const totalUnread = conversations.reduce((sum, c) => sum + Math.max(0, c.unreadByAdmin || 0), 0);
          sendJson(res, 200, { ok: true, totalUnread, conversations });
          return;
        }

        if (pathname.startsWith("/api/admin/messages/") && pathname.endsWith("/reply") && method === "POST") {
          const deviceId = sanitizeDeviceId(decodeURIComponent(pathname.slice("/api/admin/messages/".length, -"/reply".length)));
          if (!deviceId) {
            sendJson(res, 400, { error: "رقم الجهاز غير صالح" });
            return;
          }
          const body = await readJsonBody(req, 16 * 1024);
          const text = typeof body.text === "string" ? body.text.trim().slice(0, 1000) : "";
          if (!text) {
            sendJson(res, 400, { error: "أدخل نص الرد أولًا." });
            return;
          }
          const nowIso = new Date(now()).toISOString();
          const conv = await getConversation(deviceId);
          const replyMsg: DeviceChatMessage = {
            id: `rep-${now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
            sender: "admin",
            text,
            createdAt: nowIso,
          };
          const updated: DeviceConversation = {
            deviceId,
            messages: [...conv.messages, replyMsg].slice(-100),
            unreadByAdmin: 0,
            unreadByUser: (conv.unreadByUser || 0) + 1,
            lastMessageAt: nowIso,
            lastMessagePreview: text.slice(0, 80),
          };
          await saveConversation(updated);
          sendJson(res, 200, { ok: true, message: replyMsg, conversation: updated });
          return;
        }

        if (pathname.startsWith("/api/admin/messages/") && pathname.endsWith("/read") && method === "POST") {
          const deviceId = sanitizeDeviceId(decodeURIComponent(pathname.slice("/api/admin/messages/".length, -"/read".length)));
          if (!deviceId) {
            sendJson(res, 400, { error: "رقم الجهاز غير صالح" });
            return;
          }
          const conv = await getConversation(deviceId);
          await saveConversation({ ...conv, unreadByAdmin: 0 });
          sendJson(res, 200, { ok: true });
          return;
        }

        // User-submitted Ad Requests
        if (pathname === "/api/admin/submissions" && method === "GET") {
          const submissions = await listPendingSubmissions();
          sendJson(res, 200, { ok: true, submissions });
          return;
        }

        if (pathname.startsWith("/api/admin/submissions/") && pathname.endsWith("/approve") && method === "POST") {
          const subId = decodeURIComponent(pathname.slice("/api/admin/submissions/".length, -"/approve".length)).replace(/[^a-zA-Z0-9_-]/g, "");
          if (!subId) {
            sendJson(res, 400, { error: "معرّف الطلب غير صالح" });
            return;
          }
          const doc = await store.get(`adSubmissions/${subId}`);
          if (!doc?.payloadJson?.stringValue) {
            sendJson(res, 404, { error: "الطلب غير موجود أو تمت مراجعته مسبقًا" });
            return;
          }
          const original = sanitizeAdSubmission(JSON.parse(doc.payloadJson.stringValue));
          if (!original) {
            sendJson(res, 404, { error: "بيانات الطلب غير صالحة" });
            return;
          }
          const overrides = await readJsonBody(req);
          const permanent = overrides.permanent === true;
          const durationDays = permanent ? null : clampDurationDays(overrides.durationDays ?? original.requestedDays, original.requestedDays);
          const nowMs = now();
          const startsAt = new Date(nowMs).toISOString();
          const expiresAt = durationDays ? computeExpiresAtIso(durationDays, nowMs) : "";

          const adCandidate = sanitizeAdBanner({
            id: `ad-${nowMs.toString(36)}`,
            title: typeof overrides.title === "string" && overrides.title.trim() ? overrides.title : original.title,
            subtitle: typeof overrides.subtitle === "string" ? overrides.subtitle : original.subtitle,
            fullDescription: typeof overrides.fullDescription === "string" ? overrides.fullDescription : original.fullDescription,
            advertiserName: typeof overrides.advertiserName === "string" ? overrides.advertiserName : original.advertiserName,
            contactPhone: typeof overrides.contactPhone === "string" ? overrides.contactPhone : original.contactPhone,
            targetUrl: typeof overrides.targetUrl === "string" ? overrides.targetUrl : original.targetUrl,
            promoCode: typeof overrides.promoCode === "string" ? overrides.promoCode : original.promoCode,
            accentColor: typeof overrides.accentColor === "string" ? overrides.accentColor : original.accentColor,
            banners: Array.isArray(overrides.banners) ? overrides.banners : original.banners,
            imageUrl: Array.isArray(overrides.banners) ? overrides.banners[0] || "" : original.banners[0] || "",
            flashMediaUrl: typeof overrides.flashMediaUrl === "string" ? overrides.flashMediaUrl : original.flashMediaUrl,
            badgeText: typeof overrides.badgeText === "string" && overrides.badgeText.trim()
              ? overrides.badgeText
              : adContentTypeLabel(original.adType),
            ctaText: typeof overrides.ctaText === "string" && overrides.ctaText.trim() ? overrides.ctaText : "عرض الإعلان",
            placement: overrides.placement === "bottom" ? "bottom" : "top",
            flashStyle: typeof overrides.flashStyle === "string" ? overrides.flashStyle : "pulse",
            openMode: overrides.openMode === "direct" ? "direct" : "landing",
            adType: overrides.adType || original.adType,
            approvalStatus: "approved",
            isActive: true,
            clicks: 0,
            durationDays,
            startsAt,
            expiresAt,
          });
          if (!adCandidate) {
            sendJson(res, 400, { error: "تعذّر تجهيز بيانات الإعلان" });
            return;
          }
          const config = await getConfigState();
          const saved = await saveConfigState({
            ...config,
            ads: [adCandidate, ...config.ads],
          });
          await store.delete(`adSubmissions/${subId}`);
          sendJson(res, 200, { ok: true, ad: adCandidate, config: saved });
          return;
        }

        if (pathname.startsWith("/api/admin/submissions/") && method === "DELETE") {
          const subId = decodeURIComponent(pathname.slice("/api/admin/submissions/".length)).replace(/[^a-zA-Z0-9_-]/g, "");
          if (!subId) {
            sendJson(res, 400, { error: "معرّف الطلب غير صالح" });
            return;
          }
          await store.delete(`adSubmissions/${subId}`);
          sendJson(res, 200, { ok: true });
          return;
        }

        // Admin Media Uploads
        if (pathname === "/api/admin/upload-binary" && method === "POST") {
          const rawName = String(reqUrl.searchParams.get("filename") || req.headers["x-filename"] || "banner.jpg");
          const buf = await readRawBody(req, MAX_UPLOAD_BYTES);
          const stored = await storeMediaBuffer(req, rawName, buf);
          if (!stored.ok) {
            sendJson(res, 400, { error: stored.error });
            return;
          }
          sendJson(res, 200, stored);
          return;
        }

        if (pathname === "/api/admin/upload-media" && method === "POST") {
          const body = await readJsonBody(req, 30 * 1024 * 1024);
          const rawName = typeof body.filename === "string" ? body.filename : "banner.jpg";
          const cleanB64 = (typeof body.dataBase64 === "string" ? body.dataBase64 : "").trim().replace(/^data:[^;]+;base64,/, "");
          if (!cleanB64) {
            sendJson(res, 400, { error: "لا توجد بيانات للملف" });
            return;
          }
          const stored = await storeMediaBuffer(req, rawName, Buffer.from(cleanB64, "base64"));
          if (!stored.ok) {
            sendJson(res, 400, { error: stored.error });
            return;
          }
          sendJson(res, 200, stored);
          return;
        }

        sendJson(res, 404, { error: "المسار غير موجود" });
        return;
      }

      // ============================
      // AD MEDIA STREAMING (with HTTP Range 206)
      // ============================
      if (pathname.startsWith("/ad-media/") && (method === "GET" || method === "HEAD")) {
        const fileId = path.basename(pathname.slice("/ad-media/".length));
        if (!/^[a-zA-Z0-9._-]+$/.test(fileId)) {
          res.writeHead(400);
          res.end();
          return;
        }
        let cached = mediaMemoryCache.get(fileId);
        if (!cached && method === "HEAD") {
          const meta = await store.get(`adMedia/${fileId}`);
          if (!meta?.sizeBytes?.integerValue) {
            res.writeHead(404);
            res.end();
            return;
          }
          res.writeHead(200, {
            "Content-Type": meta.mimeType?.stringValue || "application/octet-stream",
            "Content-Length": meta.sizeBytes.integerValue,
            "Accept-Ranges": "bytes",
            "Cache-Control": "public, max-age=31536000, immutable",
            "Access-Control-Allow-Origin": "*",
          });
          res.end();
          return;
        }
        if (!cached) {
          const meta = await store.get(`adMedia/${fileId}`);
          if (!meta?.chunkCount?.integerValue) {
            res.writeHead(404);
            res.end();
            return;
          }
          const count = Number.parseInt(meta.chunkCount.integerValue, 10) || 0;
          const parts = await runInBatches(
            Array.from({ length: count }, (_, i) => i),
            10,
            (i) => store.get(`adMediaChunks/${fileId}_${i}`),
          );
          if (parts.some((p) => !p?.data?.stringValue)) {
            res.writeHead(404);
            res.end();
            return;
          }
          const b64 = parts.map((p) => p?.data?.stringValue || "").join("");
          const bytes = Buffer.from(b64, "base64");
          const mimeType = meta.mimeType?.stringValue || "application/octet-stream";
          cached = { mimeType, bytes };
          putMediaCache(fileId, mimeType, bytes);
        }

        const { bytes, mimeType } = cached;
        if (method === "HEAD") {
          res.writeHead(200, {
            "Content-Type": mimeType,
            "Content-Length": String(bytes.length),
            "Accept-Ranges": "bytes",
            "Cache-Control": "public, max-age=31536000, immutable",
            "Access-Control-Allow-Origin": "*",
          });
          res.end();
          return;
        }

        const rangeHeader = String(req.headers.range || "").trim();
        if (rangeHeader.startsWith("bytes=") && bytes.length > 0) {
          const firstSpec = (rangeHeader.slice(6).split(",")[0] || "").trim();
          const [startStr = "", endStr = ""] = firstSpec.split("-");
          let start = startStr ? Number.parseInt(startStr, 10) : NaN;
          let end = endStr ? Number.parseInt(endStr, 10) : bytes.length - 1;
          if (Number.isNaN(start) && !Number.isNaN(end)) {
            start = Math.max(0, bytes.length - end);
            end = bytes.length - 1;
          }
          if (Number.isNaN(start) || start < 0 || start >= bytes.length || Number.isNaN(end) || end < start) {
            res.writeHead(416, { "Content-Range": `bytes */${bytes.length}` });
            res.end();
            return;
          }
          end = Math.min(end, bytes.length - 1);
          const slice = bytes.subarray(start, end + 1);
          res.writeHead(206, {
            "Content-Type": mimeType,
            "Content-Length": String(slice.length),
            "Content-Range": `bytes ${start}-${end}/${bytes.length}`,
            "Accept-Ranges": "bytes",
            "Cache-Control": "public, max-age=31536000, immutable",
            "Access-Control-Allow-Origin": "*",
          });
          res.end(slice);
          return;
        }

        res.writeHead(200, {
          "Content-Type": mimeType,
          "Content-Length": String(bytes.length),
          "Accept-Ranges": "bytes",
          "Cache-Control": "public, max-age=31536000, immutable",
          "Access-Control-Allow-Origin": "*",
        });
        res.end(bytes);
        return;
      }

      // ============================
      // PRIVATE-REPO OTA ASSET PROXY (token stays strictly on server)
      // ============================
      if (pathname.startsWith("/api/updates/asset/") && (method === "GET" || method === "HEAD")) {
        if (!cfg.githubOtaToken) {
          sendJson(res, 404, { error: "Private OTA proxy not enabled" });
          return;
        }
        const assetKey = decodeURIComponent(pathname.slice("/api/updates/asset/".length)).replace(/[^0-9]/g, "");
        if (!assetKey) {
          res.writeHead(400);
          res.end();
          return;
        }
        const indexed = privateAssetIndex.get(assetKey);
        const apiUrl = indexed?.apiUrl || `https://api.github.com/repos/${cfg.repo}/releases/assets/${assetKey}`;
        const ghRes = await doFetch(apiUrl, {
          headers: {
            Authorization: `Bearer ${cfg.githubOtaToken}`,
            Accept: "application/octet-stream",
            "User-Agent": "AwwadDownload-CloudRun-OTA/1.0",
          },
          signal: AbortSignal.timeout(20_000),
        });
        if (!ghRes.ok) {
          res.writeHead(ghRes.status === 404 ? 404 : 502);
          res.end();
          return;
        }
        const arrBuf = await ghRes.arrayBuffer();
        const bytes = Buffer.from(arrBuf);
        const ct = indexed?.contentType || ghRes.headers.get("content-type") || "application/octet-stream";
        res.writeHead(200, {
          "Content-Type": ct,
          "Content-Length": String(bytes.length),
          "Cache-Control": "public, max-age=31536000, immutable",
        });
        if (method === "HEAD") {
          res.end();
        } else {
          res.end(bytes);
        }
        return;
      }

      // ============================
      // EXPO UPDATES PROTOCOL V1
      // ============================
      if (pathname === "/api/updates" && method === "GET") {
        res.setHeader("expo-protocol-version", "1");
        res.setHeader("expo-sfv-version", "0");
        res.setHeader("expo-manifest-filters", "");
        res.setHeader("expo-server-defined-headers", "");
        res.setHeader("cache-control", "private, max-age=0");

        const protoVer = String(req.headers["expo-protocol-version"] || "");
        const platform = String(req.headers["expo-platform"] || "");
        const runtimeVersion = String(req.headers["expo-runtime-version"] || "");
        const currentId = String(req.headers["expo-current-update-id"] || "").toLowerCase();

        if (protoVer !== "1") {
          sendJson(res, 406, { error: "Only Expo Updates protocol version 1 is supported." });
          return;
        }
        if (platform !== "android") {
          sendJson(res, 404, { error: "No update is available for this platform." });
          return;
        }
        if (!runtimeVersion) {
          sendJson(res, 400, { error: "The expo-runtime-version header is required." });
          return;
        }

        // Verified JS-bridge-identical Android runtimes (same Expo module signatures, events, and SDK across apk-build-49..58)
        const COMPATIBLE_ANDROID_RUNTIMES = new Set([
          "d95ccbbe0187c08a24e604c4ef6d2b0eeffa7934",
          "dcf381f3e815c61247b76eb601e1f1d14f2b005d",
          "8f3012a5c469b34255dc79be987551249c0ffd1b",
        ]);
        const isCompatibleRuntime = (manifestRv: string, requestedRv: string): boolean =>
          manifestRv === requestedRv ||
          (COMPATIBLE_ANDROID_RUNTIMES.has(manifestRv) && COMPATIBLE_ANDROID_RUNTIMES.has(requestedRv));

        let matched: { body: string; manifest: UpdateManifest } | null = null;
        if (cfg.githubOtaToken) {
          const origin = getRequestOrigin(req);
          const privateCandidates = await fetchPrivateRepoManifests(origin, [
            "expo-update-manifest.json",
            "expo-update-manifest-admin.json",
          ]).catch(() => []);
          matched = privateCandidates.find((c) => isCompatibleRuntime(c.manifest.runtimeVersion, runtimeVersion)) ?? null;
        }
        if (!matched) {
          const manifestUrls = [
            `${githubReleaseLatest}/expo-update-manifest.json`,
            `${githubReleaseLatest}/expo-update-manifest-admin.json`,
          ];
          for (const mUrl of manifestUrls) {
            try {
              const candidate = await fetchPublicManifest(mUrl);
              if (candidate && isCompatibleRuntime(candidate.manifest.runtimeVersion, runtimeVersion)) {
                matched = candidate;
                break;
              }
            } catch {
              // Try next manifest URL
            }
          }
        }

        if (!matched || matched.manifest.id.toLowerCase() === currentId) {
          console.log(`[updates] 204 rv=${runtimeVersion.slice(0, 8)} cur=${currentId.slice(0, 8) || "none"}`);
          res.writeHead(204);
          res.end();
          return;
        }

        console.log(`[updates] 200 rv=${runtimeVersion.slice(0, 8)} cur=${currentId.slice(0, 8) || "none"} next=${matched.manifest.id.slice(0, 8)}`);
        const outJson =
          matched.manifest.runtimeVersion === runtimeVersion
            ? matched.body
            : JSON.stringify({ ...matched.manifest, runtimeVersion });
        const body = Buffer.from(outJson, "utf8");
        res.writeHead(200, {
          "Content-Type": "application/expo+json; charset=utf-8",
          "Content-Length": String(body.length),
        });
        res.end(body);
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Internal error";
      if (msg === "PAYLOAD_TOO_LARGE") {
        sendJson(res, 413, { error: "حجم البيانات كبير جدًا" });
        return;
      }
      console.error("[cloud-api] error:", msg);
      sendJson(res, 500, { error: "حدث خطأ في السيرفر" });
    }
  };
}
