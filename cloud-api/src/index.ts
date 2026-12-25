import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import {
  DEFAULT_APP_CONTROL_CONFIG,
  normalizeAppControlConfig,
  type AppControlConfig,
} from "../../shared/app-control";
import { ADMIN_WEB_HTML } from "./admin-html";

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
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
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
    signal: AbortSignal.timeout(6000),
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
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Firestore PATCH ${docPath} failed: ${res.status} ${text.slice(0, 200)}`);
  }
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
  const entry = { expiresAt: Date.now() + OTA_CACHE_MS, body, manifest };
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
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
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

const server = http.createServer(async (req, res) => {
  const rawUrl = req.url || "/";
  const reqUrl = new URL(rawUrl, "http://localhost");
  const pathname = reqUrl.pathname;
  const method = req.method || "GET";

  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, x-admin-pin, expo-protocol-version, expo-platform, expo-runtime-version, expo-current-update-id",
      "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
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

    if (pathname === "/api/app-config" && method === "GET") {
      const state = await getStoredState();
      sendJson(res, 200, state.config);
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
      const body = await readJsonBody(req);
      const rawName = typeof body.filename === "string" ? body.filename : "banner.jpg";
      const rawB64 = typeof body.dataBase64 === "string" ? body.dataBase64.trim() : "";
      const cleanB64 = rawB64.replace(/^data:[^;]+;base64,/, "");
      if (!cleanB64) {
        sendJson(res, 400, { error: "لا توجد بيانات للملف" });
        return;
      }
      const buf = Buffer.from(cleanB64, "base64");
      if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
        sendJson(res, 400, { error: "حجم الملف يجب أن يكون أقل من 8 ميجابايت" });
        return;
      }
      const extRaw = path.extname(rawName).toLowerCase();
      const ext = ALLOWED_MEDIA_EXTS.has(extRaw) ? extRaw : ".jpg";
      const mimeType = MEDIA_MIME_MAP[ext] || "application/octet-stream";
      const fileId = `banner-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}${ext}`;
      const normalizedB64 = buf.toString("base64");
      const chunkCount = Math.ceil(normalizedB64.length / CHUNK_CHAR_SIZE);

      await Promise.all(
        Array.from({ length: chunkCount }, (_, i) =>
          firestoreSet(`adMediaChunks/${fileId}_${i}`, {
            data: { stringValue: normalizedB64.slice(i * CHUNK_CHAR_SIZE, (i + 1) * CHUNK_CHAR_SIZE) },
          }),
        ),
      );
      await firestoreSet(`adMedia/${fileId}`, {
        mimeType: { stringValue: mimeType },
        chunkCount: { integerValue: String(chunkCount) },
        sizeBytes: { integerValue: String(buf.length) },
        createdAt: { stringValue: new Date().toISOString() },
      });

      const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
      const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
      const url = host ? `${proto}://${host}/ad-media/${fileId}` : `/ad-media/${fileId}`;
      sendJson(res, 200, { ok: true, url, filename: fileId });
      return;
    }

    if (pathname.startsWith("/ad-media/") && method === "GET") {
      const fileId = path.basename(pathname.slice("/ad-media/".length));
      if (!/^[a-zA-Z0-9._-]+$/.test(fileId)) {
        res.writeHead(400);
        res.end();
        return;
      }
      const meta = await firestoreGet(`adMedia/${fileId}`);
      if (!meta?.chunkCount?.integerValue) {
        res.writeHead(404);
        res.end();
        return;
      }
      const count = Number.parseInt(meta.chunkCount.integerValue, 10) || 0;
      const parts = await Promise.all(
        Array.from({ length: count }, (_, i) => firestoreGet(`adMediaChunks/${fileId}_${i}`)),
      );
      const b64 = parts.map((p) => p?.data?.stringValue || "").join("");
      const bytes = Buffer.from(b64, "base64");
      const mimeType = meta.mimeType?.stringValue || "application/octet-stream";
      res.writeHead(200, {
        "Content-Type": mimeType,
        "Content-Length": String(bytes.length),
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
        res.writeHead(204);
        res.end();
        return;
      }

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
