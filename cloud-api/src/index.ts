import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import {
  adContentTypeLabel,
  clampDurationDays,
  computeExpiresAtIso,
  DEFAULT_APP_CONTROL_CONFIG,
  isAdCurrentlyVisible,
  normalizeAppControlConfig,
  sanitizeAdBanner,
  sanitizeAdSubmission,
  type AdBannerItem,
  type AdSubmissionItem,
  type AppControlConfig,
} from "../../shared/app-control";
import {
  checkContentSafety,
  INAPPROPRIATE_CONTENT_MESSAGE,
} from "../../shared/content-safety";
import { ADMIN_WEB_HTML } from "./admin-html";
import { SUBMIT_AD_WEB_HTML } from "./submit-ad-html";

const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT || process.env.GCP_PROJECT || "bamboo-bonito-d6t0w";
const DATABASE_ID = process.env.FIRESTORE_DATABASE_ID || "awwad-download-db";
const DEFAULT_PIN = process.env.ADMIN_PANEL_PIN || "203040";
const PORT = Number.parseInt(process.env.PORT || "8080", 10) || 8080;

const GITHUB_RELEASE_LATEST = "https://github.com/awwad203040/AwwadDownload/releases/latest/download";
const MANIFEST_URLS = [
  `${GITHUB_RELEASE_LATEST}/expo-update-manifest.json`,
  `${GITHUB_RELEASE_LATEST}/expo-update-manifest-admin.json`,
];
const OTA_CACHE_MS = 30_000;
const CHUNK_CHAR_SIZE = 700_000; // stays comfortably under Firestore's 1 MiB document limit
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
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

type StoredState = {
  config: AppControlConfig;
  adminPinHash: string;
  signingSecret: string;
};

type UpdateManifest = {
  id: string;
  runtimeVersion: string;
  launchAsset: { url: string };
  assets: Array<{ url: string }>;
  extra?: { expoClient?: Record<string, unknown>; [key: string]: unknown };
  [key: string]: unknown;
};

let cachedAccessToken = "";
let accessTokenExpiry = 0;

async function getGcpAccessToken(): Promise<string> {
  if (cachedAccessToken && Date.now() < accessTokenExpiry) {
    return cachedAccessToken;
  }
  const envToken = process.env.GCP_ACCESS_TOKEN;
  if (envToken) return envToken;

  const res = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
    {
      headers: { "Metadata-Flavor": "Google" },
      signal: AbortSignal.timeout(4000),
    },
  );
  if (!res.ok) {
    throw new Error(`Metadata token request failed with ${res.status}`);
  }
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedAccessToken = data.access_token;
  accessTokenExpiry = Date.now() + Math.max(60, (data.expires_in || 300) - 60) * 1000;
  return cachedAccessToken;
}

function firestoreDocUrl(docPath: string): string {
  return `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/${docPath}`;
}

type FirestoreFields = Record<string, { stringValue?: string; integerValue?: string }>;

async function firestoreGet(docPath: string): Promise<FirestoreFields | null> {
  const token = await getGcpAccessToken();
  const res = await fetch(firestoreDocUrl(docPath), {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore GET ${docPath} failed: ${res.status}`);
  const data = (await res.json()) as { fields?: FirestoreFields };
  return data.fields ?? null;
}

async function firestoreSet(docPath: string, fields: FirestoreFields): Promise<void> {
  const token = await getGcpAccessToken();
  const res = await fetch(firestoreDocUrl(docPath), {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Firestore PATCH ${docPath} failed: ${res.status} ${text.slice(0, 200)}`);
  }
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

const MAX_MEDIA_CACHE_BYTES = 32 * 1024 * 1024;
const mediaMemoryCache = new Map<string, { mimeType: string; bytes: Buffer }>();
let mediaCacheTotalBytes = 0;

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

async function firestoreList(collectionPath: string): Promise<Array<{ name: string; fields: FirestoreFields }>> {
  const token = await getGcpAccessToken();
  const res = await fetch(`${firestoreDocUrl(collectionPath)}?pageSize=100`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Firestore LIST ${collectionPath} failed: ${res.status}`);
  const data = (await res.json()) as { documents?: Array<{ name: string; fields?: FirestoreFields }> };
  return (data.documents || []).map((d) => ({ name: d.name, fields: d.fields ?? {} }));
}

async function firestoreDelete(docPath: string): Promise<void> {
  const token = await getGcpAccessToken();
  const res = await fetch(firestoreDocUrl(docPath), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Firestore DELETE ${docPath} failed: ${res.status}`);
  }
}

const rateBuckets = new Map<string, number[]>();

function isRateLimited(req: http.IncomingMessage, bucket: string, maxRequests: number, windowMs: number): boolean {
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "anon").split(",")[0].trim();
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const timestamps = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRequests) {
    rateBuckets.set(key, timestamps);
    return true;
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  if (rateBuckets.size > 500) {
    const oldest = rateBuckets.keys().next().value;
    if (oldest) rateBuckets.delete(oldest);
  }
  return false;
}

async function storeMediaBuffer(
  req: http.IncomingMessage,
  rawName: string,
  buf: Buffer,
): Promise<{ ok: true; url: string; filename: string } | { ok: false; error: string }> {
  if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
    return { ok: false, error: "حجم الملف يجب أن يكون 20 ميجابايت أو أقل" };
  }
  const extRaw = path.extname(rawName || "banner.jpg").toLowerCase();
  const ext = ALLOWED_MEDIA_EXTS.has(extRaw) ? extRaw : ".jpg";
  const mimeType = MEDIA_MIME_MAP[ext] || "application/octet-stream";
  const fileId = `banner-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}${ext}`;
  const normalizedB64 = buf.toString("base64");
  const chunkCount = Math.ceil(normalizedB64.length / CHUNK_CHAR_SIZE);

  await runInBatches(
    Array.from({ length: chunkCount }, (_, i) => i),
    10,
    (i) =>
      firestoreSet(`adMediaChunks/${fileId}_${i}`, {
        data: { stringValue: normalizedB64.slice(i * CHUNK_CHAR_SIZE, (i + 1) * CHUNK_CHAR_SIZE) },
      }),
  );
  await firestoreSet(`adMedia/${fileId}`, {
    mimeType: { stringValue: mimeType },
    chunkCount: { integerValue: String(chunkCount) },
    sizeBytes: { integerValue: String(buf.length) },
    createdAt: { stringValue: new Date().toISOString() },
  });
  putMediaCache(fileId, mimeType, buf);

  const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  const url = host ? `${proto}://${host}/ad-media/${fileId}` : `/ad-media/${fileId}`;
  return { ok: true, url, filename: fileId };
}

async function storeMediaChunked(
  req: http.IncomingMessage,
  rawName: string,
  rawB64: string,
): Promise<{ ok: true; url: string; filename: string } | { ok: false; error: string }> {
  const cleanB64 = rawB64.trim().replace(/^data:[^;]+;base64,/, "");
  if (!cleanB64) return { ok: false, error: "لا توجد بيانات للملف" };
  return storeMediaBuffer(req, rawName, Buffer.from(cleanB64, "base64"));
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

function hashPin(pin: string): string {
  return crypto.createHash("sha256").update(`awadload:${pin.trim()}`).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function issueAdminToken(pinHash: string, secret: string): string {
  const exp = Date.now() + 7 * 24 * 3600 * 1000;
  const payload = Buffer.from(JSON.stringify({ exp, ph: pinHash.slice(0, 16) })).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string, pinHash: string, secret: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  if (!safeEqual(sig, expected)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      exp?: number;
      ph?: string;
    };
    if (!parsed.exp || parsed.exp < Date.now()) return false;
    return parsed.ph === pinHash.slice(0, 16);
  } catch {
    return false;
  }
}

async function getStoredState(): Promise<StoredState> {
  const fields = await firestoreGet("appControl/state");
  if (fields?.configJson?.stringValue) {
    const parsed = normalizeAppControlConfig(JSON.parse(fields.configJson.stringValue));
    const adminPinHash = fields.adminPinHash?.stringValue || hashPin(DEFAULT_PIN);
    const signingSecret = fields.signingSecret?.stringValue || "";
    if (signingSecret) {
      return { config: parsed, adminPinHash, signingSecret };
    }
    const generatedSecret = crypto.randomBytes(32).toString("hex");
    const next: StoredState = { config: parsed, adminPinHash, signingSecret: generatedSecret };
    await saveStoredState(next);
    return next;
  }
  const initial: StoredState = {
    config: { ...DEFAULT_APP_CONTROL_CONFIG, updatedAt: new Date().toISOString() },
    adminPinHash: hashPin(DEFAULT_PIN),
    signingSecret: crypto.randomBytes(32).toString("hex"),
  };
  await saveStoredState(initial);
  return initial;
}

async function saveStoredState(state: StoredState): Promise<StoredState> {
  const clean: StoredState = {
    config: normalizeAppControlConfig({
      ...state.config,
      updatedAt: new Date().toISOString(),
    }),
    adminPinHash: state.adminPinHash,
    signingSecret: state.signingSecret,
  };
  await firestoreSet("appControl/state", {
    configJson: { stringValue: JSON.stringify(clean.config) },
    adminPinHash: { stringValue: clean.adminPinHash },
    signingSecret: { stringValue: clean.signingSecret },
    updatedAt: { stringValue: clean.config.updatedAt },
  });
  return clean;
}

function isAuthorized(req: http.IncomingMessage, state: StoredState): boolean {
  const auth = String(req.headers.authorization || "");
  if (auth.startsWith("Bearer ")) {
    if (verifyAdminToken(auth.slice(7).trim(), state.adminPinHash, state.signingSecret)) {
      return true;
    }
  }
  const pinHeader = String(req.headers["x-admin-pin"] || "").trim();
  if (pinHeader && safeEqual(hashPin(pinHeader), state.adminPinHash)) {
    return true;
  }
  return false;
}

const otaCache = new Map<string, { expiresAt: number; body: string; manifest: UpdateManifest } | { expiresAt: number; missing: true }>();

function isReleaseAssetUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      u.hostname === "github.com" &&
      u.pathname.startsWith("/awwad203040/AwwadDownload/releases/download/")
    );
  } catch {
    return false;
  }
}

async function fetchManifest(url: string) {
  const cached = otaCache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return "missing" in cached ? null : cached;
  }
  const res = await fetch(url, {
    headers: {
      Accept: "application/json, */*;q=0.8",
      "User-Agent": "AwwadDownload-CloudRun-OTA/1.0",
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) {
    otaCache.set(url, { expiresAt: Date.now() + OTA_CACHE_MS, missing: true });
    return null;
  }
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
  const body = await res.text();
  const manifest = JSON.parse(body) as UpdateManifest;
  if (
    typeof manifest.id !== "string" ||
    typeof manifest.runtimeVersion !== "string" ||
    !manifest.launchAsset ||
    !Array.isArray(manifest.assets) ||
    !isReleaseAssetUrl(manifest.launchAsset.url) ||
    !manifest.assets.every((a) => isReleaseAssetUrl(a?.url))
  ) {
    throw new Error("Invalid OTA manifest");
  }
  let resolvedBody = body;
  const isAdminManifest = url.includes("admin") || manifest.runtimeVersion === "c941741a13289e49be44b00e54fc6ee3ab4702cc";
  if (!manifest.extra?.expoClient) {
    const scheme = isAdminManifest ? "awwadadmin" : "manus267488805331524";
    const pkg = isAdminManifest ? "space.manus.awadload.admin" : "space.manus.awadload.t267488805331524";
    manifest.extra = {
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
    };
    resolvedBody = JSON.stringify(manifest);
  }
  const entry = { expiresAt: Date.now() + OTA_CACHE_MS, body: resolvedBody, manifest };
  otaCache.set(url, entry);
  return entry;
}

function sendJson(res: http.ServerResponse, status: number, data: unknown, extraHeaders: Record<string, string> = {}) {
  const body = Buffer.from(JSON.stringify(data), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-admin-pin, expo-protocol-version, expo-platform, expo-runtime-version, expo-current-update-id",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody(req: http.IncomingMessage, maxBytes = 15 * 1024 * 1024): Promise<Record<string, unknown>> {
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
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  const parsed = JSON.parse(text) as unknown;
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

type FastInspectResult = {
  ok: boolean;
  blocked?: boolean;
  blockReason?: string;
  title?: string;
  description?: string;
  duration?: number | null;
  thumbnail?: string;
  uploader?: string;
  platform?: string;
  resolvedUrl: string;
  heights?: number[];
  isFamilyFriendly?: boolean | null;
  possiblySensitive?: boolean | null;
  ageRestricted?: boolean | null;
  rating?: string;
};

const INSPECT_CACHE_MS = 10 * 60 * 1000;
const inspectCache = new Map<string, { expiresAt: number; data: FastInspectResult }>();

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

async function inspectViaYouTubeOembed(url: string): Promise<FastInspectResult | null> {
  const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, {
    signal: AbortSignal.timeout(3500),
    headers: { Accept: "application/json" },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
  if (!data.title) return null;
  return {
    ok: true,
    title: data.title,
    uploader: data.author_name || "",
    thumbnail: data.thumbnail_url || "",
    duration: null,
    platform: "YouTube",
    resolvedUrl: url,
    heights: [],
  };
}

async function inspectViaTikWm(url: string): Promise<FastInspectResult | null> {
  const res = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`, {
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
  const res = await fetch(`https://api.fxtwitter.com/${handle}/status/${id}`, {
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
  return {
    ok: true,
    title: (tweet.text || "فيديو X").replace(/https?:\/\/t\.co\/\S+/g, "").trim() || "فيديو X",
    duration: typeof video?.duration === "number" && video.duration > 0 ? video.duration : null,
    thumbnail: video?.thumbnail_url || "",
    uploader: tweet.author?.name || tweet.author?.screen_name || "",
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
    if (parsedCurrent.protocol !== "https:" || !isAllowedSocialHost(parsedCurrent.hostname)) {
      return null;
    }
    res = await fetch(currentUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(4000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ar,en-US;q=0.9,en;q=0.8",
      },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      void res.body?.cancel().catch(() => undefined);
      if (!loc) break;
      const nextUrl = new URL(loc, currentUrl);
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

  const isFamilyFriendly =
    familyFriendlyRaw === "false" ? false : familyFriendlyRaw === "true" ? true : null;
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

  // Screen explicit adult domains & keywords immediately before host allowlist check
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
  if (cached && cached.expiresAt > Date.now()) {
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
      inspectCache.set(rawUrl, { expiresAt: Date.now() + INSPECT_CACHE_MS, data: blockedResult });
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
    inspectCache.set(rawUrl, { expiresAt: Date.now() + INSPECT_CACHE_MS, data: finalResult });
  }
  return finalResult;
}

const server = http.createServer(async (req, res) => {
  const rawUrl = req.url || "/";
  const reqUrl = new URL(rawUrl, "http://localhost");
  const pathname = reqUrl.pathname;
  const method = req.method || "GET";

  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, x-admin-pin, expo-protocol-version, expo-platform, expo-runtime-version, expo-current-update-id",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    });
    res.end();
    return;
  }

  try {
    if (pathname === "/" && method === "GET") {
      res.writeHead(302, { Location: "/admin" });
      res.end();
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

    if (pathname === "/download/latest.apk" && method === "GET") {
      res.writeHead(302, { Location: `${GITHUB_RELEASE_LATEST}/Awwad.Download.apk` });
      res.end();
      return;
    }

    if (pathname === "/download/admin.apk" && method === "GET") {
      res.writeHead(302, { Location: `${GITHUB_RELEASE_LATEST}/AwwadDownload-Admin.apk` });
      res.end();
      return;
    }

    if (pathname === "/api/health" && method === "GET") {
      sendJson(res, 200, { ok: true, backend: "gcp-cloud-run", database: DATABASE_ID, timestamp: Date.now() });
      return;
    }

    if (pathname === "/api/inspect" && method === "GET") {
      const targetUrl = (reqUrl.searchParams.get("url") || "").trim();
      const result = await fastInspectSocialUrl(targetUrl);
      sendJson(res, 200, result);
      return;
    }

    if (pathname === "/api/app-config" && method === "GET") {
      const state = await getStoredState();
      const now = Date.now();
      const publicConfig: AppControlConfig = {
        ...state.config,
        ads: state.config.ads.filter((ad) => isAdCurrentlyVisible(ad, now)),
      };
      sendJson(res, 200, publicConfig);
      return;
    }

    if (pathname === "/api/ads/upload-media" && method === "POST") {
      if (isRateLimited(req, "pub-upload", 12, 10 * 60 * 1000)) {
        sendJson(res, 429, { error: "تم تجاوز الحد المسموح للرفع مؤقتًا، حاول بعد دقائق." });
        return;
      }
      const body = await readJsonBody(req, 30 * 1024 * 1024);
      const rawName = typeof body.filename === "string" ? body.filename : "banner.jpg";
      const rawB64 = typeof body.dataBase64 === "string" ? body.dataBase64 : "";
      const stored = await storeMediaChunked(req, rawName, rawB64);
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
        console.log(`[ads-upload] fail size=${buf.length} name=${rawName.slice(0, 40)}`);
        sendJson(res, 400, { error: stored.error });
        return;
      }
      console.log(`[ads-upload] ok size=${buf.length} file=${stored.filename}`);
      sendJson(res, 200, stored);
      return;
    }

    if (pathname === "/api/admin/upload-binary" && method === "POST") {
      const state = await getStoredState();
      if (!isAuthorized(req, state)) {
        sendJson(res, 401, { error: "غير مصرح" });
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
      const id = `REQ-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
      const submission = sanitizeAdSubmission({
        ...body,
        id,
        status: "pending",
        createdAt: new Date().toISOString(),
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
      await firestoreSet(`adSubmissions/${submission.id}`, {
        payloadJson: { stringValue: JSON.stringify(submission) },
        status: { stringValue: "pending" },
        createdAt: { stringValue: submission.createdAt },
      });
      console.log(`[ads-submit] ok id=${submission.id} type=${submission.adType} days=${submission.requestedDays} banners=${submission.banners.length} hasVideo=${Boolean(submission.flashMediaUrl)}`);
      sendJson(res, 200, { ok: true, submission });
      return;
    }

    if (pathname === "/api/admin/submissions" && method === "GET") {
      const state = await getStoredState();
      if (!isAuthorized(req, state)) {
        sendJson(res, 401, { error: "غير مصرح" });
        return;
      }
      const docs = await firestoreList("adSubmissions");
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
      sendJson(res, 200, { ok: true, submissions });
      return;
    }

    if (pathname.startsWith("/api/admin/submissions/") && pathname.endsWith("/approve") && method === "POST") {
      const state = await getStoredState();
      if (!isAuthorized(req, state)) {
        sendJson(res, 401, { error: "غير مصرح" });
        return;
      }
      const subId = decodeURIComponent(
        pathname.slice("/api/admin/submissions/".length, -"/approve".length),
      ).replace(/[^a-zA-Z0-9_-]/g, "");
      if (!subId) {
        sendJson(res, 400, { error: "معرّف الطلب غير صالح" });
        return;
      }
      const doc = await firestoreGet(`adSubmissions/${subId}`);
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
      const nowMs = Date.now();
      const startsAt = new Date(nowMs).toISOString();
      const expiresAt = durationDays ? computeExpiresAtIso(durationDays, nowMs) : "";

      const adCandidate = sanitizeAdBanner({
        id: `ad-${Date.now().toString(36)}`,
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
        isActive: true,
        clicks: 0,
        durationDays,
        startsAt,
        expiresAt,
      }) as AdBannerItem | null;

      if (!adCandidate) {
        sendJson(res, 400, { error: "تعذّر تجهيز بيانات الإعلان" });
        return;
      }

      const saved = await saveStoredState({
        ...state,
        config: {
          ...state.config,
          ads: [adCandidate, ...state.config.ads],
        },
      });
      await firestoreDelete(`adSubmissions/${subId}`);
      sendJson(res, 200, { ok: true, ad: adCandidate, config: saved.config });
      return;
    }

    if (pathname.startsWith("/api/admin/submissions/") && method === "DELETE") {
      const state = await getStoredState();
      if (!isAuthorized(req, state)) {
        sendJson(res, 401, { error: "غير مصرح" });
        return;
      }
      const subId = decodeURIComponent(
        pathname.slice("/api/admin/submissions/".length),
      ).replace(/[^a-zA-Z0-9_-]/g, "");
      if (!subId) {
        sendJson(res, 400, { error: "معرّف الطلب غير صالح" });
        return;
      }
      await firestoreDelete(`adSubmissions/${subId}`);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname.startsWith("/api/ad-click/") && method === "POST") {
      const id = decodeURIComponent(pathname.slice("/api/ad-click/".length));
      const state = await getStoredState();
      const updatedAds = state.config.ads.map((ad) =>
        ad.id === id ? { ...ad, clicks: ad.clicks + 1 } : ad,
      );
      await saveStoredState({ ...state, config: { ...state.config, ads: updatedAds } });
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === "/api/admin/login" && method === "POST") {
      const body = await readJsonBody(req);
      const pin = typeof body.pin === "string" ? body.pin.trim() : "";
      const state = await getStoredState();
      if (!pin || !safeEqual(hashPin(pin), state.adminPinHash)) {
        sendJson(res, 401, { error: "رمز الدخول غير صحيح" });
        return;
      }
      sendJson(res, 200, {
        token: issueAdminToken(state.adminPinHash, state.signingSecret),
        config: state.config,
      });
      return;
    }

    if (pathname === "/api/admin/state" && method === "GET") {
      const state = await getStoredState();
      if (!isAuthorized(req, state)) {
        sendJson(res, 401, { error: "غير مصرح" });
        return;
      }
      sendJson(res, 200, state.config);
      return;
    }

    if (pathname === "/api/admin/state" && method === "PUT") {
      const state = await getStoredState();
      if (!isAuthorized(req, state)) {
        sendJson(res, 401, { error: "غير مصرح" });
        return;
      }
      const body = await readJsonBody(req);
      const saved = await saveStoredState({
        ...state,
        config: normalizeAppControlConfig(body),
      });
      sendJson(res, 200, saved.config);
      return;
    }

    if (pathname === "/api/admin/pin" && method === "PUT") {
      const state = await getStoredState();
      const body = await readJsonBody(req);
      const currentPin = typeof body.currentPin === "string" ? body.currentPin.trim() : "";
      const newPin = typeof body.newPin === "string" ? body.newPin.trim() : "";
      if (!isAuthorized(req, state) && (!currentPin || !safeEqual(hashPin(currentPin), state.adminPinHash))) {
        sendJson(res, 401, { error: "رمز الدخول الحالي غير صحيح" });
        return;
      }
      if (newPin.length < 4 || newPin.length > 24) {
        sendJson(res, 400, { error: "يجب أن يكون الرمز الجديد من 4 إلى 24 خانة" });
        return;
      }
      const nextHash = hashPin(newPin);
      const saved = await saveStoredState({ ...state, adminPinHash: nextHash });
      sendJson(res, 200, {
        ok: true,
        token: issueAdminToken(saved.adminPinHash, saved.signingSecret),
      });
      return;
    }

    if (pathname === "/api/admin/upload-media" && method === "POST") {
      const state = await getStoredState();
      if (!isAuthorized(req, state)) {
        sendJson(res, 401, { error: "غير مصرح" });
        return;
      }
      const body = await readJsonBody(req, 30 * 1024 * 1024);
      const rawName = typeof body.filename === "string" ? body.filename : "banner.jpg";
      const rawB64 = typeof body.dataBase64 === "string" ? body.dataBase64 : "";
      const stored = await storeMediaChunked(req, rawName, rawB64);
      if (!stored.ok) {
        sendJson(res, 400, { error: stored.error });
        return;
      }
      sendJson(res, 200, stored);
      return;
    }

    if (pathname.startsWith("/ad-media/") && (method === "GET" || method === "HEAD")) {
      const fileId = path.basename(pathname.slice("/ad-media/".length));
      if (!/^[a-zA-Z0-9._-]+$/.test(fileId)) {
        res.writeHead(400);
        res.end();
        return;
      }

      let cached = mediaMemoryCache.get(fileId);
      if (!cached && method === "HEAD") {
        const meta = await firestoreGet(`adMedia/${fileId}`);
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
        const meta = await firestoreGet(`adMedia/${fileId}`);
        if (!meta?.chunkCount?.integerValue) {
          res.writeHead(404);
          res.end();
          return;
        }
        const count = Number.parseInt(meta.chunkCount.integerValue, 10) || 0;
        const parts = await runInBatches(
          Array.from({ length: count }, (_, i) => i),
          10,
          (i) => firestoreGet(`adMediaChunks/${fileId}_${i}`),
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

      let matched: { body: string; manifest: UpdateManifest } | null = null;
      for (const mUrl of MANIFEST_URLS) {
        try {
          const candidate = await fetchManifest(mUrl);
          if (candidate && candidate.manifest.runtimeVersion === runtimeVersion) {
            matched = candidate;
            break;
          }
        } catch {
          // Try next manifest URL
        }
      }

      if (!matched || matched.manifest.id.toLowerCase() === currentId) {
        console.log(`[updates] 204 rv=${runtimeVersion.slice(0, 8)} cur=${currentId.slice(0, 8) || "none"}`);
        res.writeHead(204);
        res.end();
        return;
      }

      console.log(`[updates] 200 rv=${runtimeVersion.slice(0, 8)} cur=${currentId.slice(0, 8) || "none"} next=${matched.manifest.id.slice(0, 8)}`);
      const body = Buffer.from(matched.body, "utf8");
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
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[cloud-api] listening on :${PORT} (project=${PROJECT_ID}, db=${DATABASE_ID})`);
});
