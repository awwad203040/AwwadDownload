import { app, BrowserWindow, clipboard, dialog, ipcMain, Notification, safeStorage, shell } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  checkContentSafety,
  ContentSafetyBlockedError,
  INAPPROPRIATE_CONTENT_MESSAGE,
} from "../../shared/content-safety";
import {
  DEFAULT_APP_CONTROL_CONFIG,
  evaluateVideoPolicy,
  normalizeAppControlConfig,
  type AppControlConfig,
} from "../../shared/app-control";
import {
  decideDesktopUpdateAction,
  isAllowedDesktopAssetUrl,
  isValidSha256Hex,
  sha256Buffer,
  type DesktopBuildMeta,
  type DesktopUpdateManifest,
} from "./update-helpers";

const API_BASE_URL = "https://awwad-download-api-546679920648.europe-west2.run.app";

let cachedRemoteConfig: AppControlConfig = DEFAULT_APP_CONTROL_CONFIG;
let cachedRemoteConfigAt = 0;

async function getLiveControlConfig(force = false): Promise<AppControlConfig> {
  if (!force && Date.now() - cachedRemoteConfigAt < 15_000) {
    return cachedRemoteConfig;
  }
  try {
    const res = await fetch(`${API_BASE_URL}/api/app-config?_t=${Date.now()}`, {
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      cachedRemoteConfig = normalizeAppControlConfig(await res.json());
      cachedRemoteConfigAt = Date.now();
    }
  } catch {
    // Keep last known policy when offline
  }
  return cachedRemoteConfig;
}

type DownloadHistoryItem = {
  id: string;
  title: string;
  sourceUrl: string;
  platform: string;
  quality: string;
  filePath: string;
  sizeBytes?: number;
  createdAt: string;
  mediaKind: "video" | "audio";
};

type LocalSettings = {
  deviceId: string;
  downloadDir: string;
  browserCookies: "none" | "chrome" | "edge" | "firefox";
  history: DownloadHistoryItem[];
  adminSessionEnc?: string;
};

let mainWindow: BrowserWindow | null = null;
let activeDownloadProc: ChildProcess | null = null;
let activeDownloadCanceled = false;

function getStorePath(): string {
  return path.join(app.getPath("userData"), "awwad-pc-state.json");
}

function getDefaultDownloadDir(): string {
  const dir = path.join(app.getPath("downloads"), "AwwadDownload");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function generateDeviceId(): string {
  return `dev-pc-${Date.now().toString(36)}-${crypto.randomBytes(5).toString("hex")}`;
}

function readLocalSettings(): LocalSettings {
  const storePath = getStorePath();
  try {
    if (fs.existsSync(storePath)) {
      const parsed = JSON.parse(fs.readFileSync(storePath, "utf8")) as Partial<LocalSettings>;
      const settings: LocalSettings = {
        deviceId: typeof parsed.deviceId === "string" && parsed.deviceId.length >= 6 ? parsed.deviceId : generateDeviceId(),
        downloadDir: typeof parsed.downloadDir === "string" && parsed.downloadDir.trim() ? parsed.downloadDir : getDefaultDownloadDir(),
        browserCookies:
          parsed.browserCookies === "chrome" || parsed.browserCookies === "edge" || parsed.browserCookies === "firefox"
            ? parsed.browserCookies
            : "none",
        history: Array.isArray(parsed.history) ? parsed.history.slice(0, 120) : [],
        adminSessionEnc: typeof parsed.adminSessionEnc === "string" ? parsed.adminSessionEnc : undefined,
      };
      fs.mkdirSync(settings.downloadDir, { recursive: true });
      return settings;
    }
  } catch {
    // Fall through to defaults
  }
  const initial: LocalSettings = {
    deviceId: generateDeviceId(),
    downloadDir: getDefaultDownloadDir(),
    browserCookies: "none",
    history: [],
  };
  writeLocalSettings(initial);
  return initial;
}

function writeLocalSettings(settings: LocalSettings): void {
  const storePath = getStorePath();
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  fs.writeFileSync(storePath, JSON.stringify(settings, null, 2), "utf8");
}

function getBinCandidates(filename: string): string[] {
  const userBin = path.join(app.getPath("userData"), "bin", filename);
  const resBin = path.join(process.resourcesPath || "", "bin", filename);
  const devBin = path.join(__dirname, "..", "bin", filename);
  return [userBin, resBin, devBin];
}

function resolveBinary(winName: string, unixName: string): string {
  const target = process.platform === "win32" ? winName : unixName;
  for (const candidate of getBinCandidates(target)) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return target;
}

function getYtdlpPath(): string {
  return resolveBinary("yt-dlp.exe", "yt-dlp");
}

function getFfmpegDir(): string | null {
  const target = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  for (const candidate of getBinCandidates(target)) {
    if (candidate && fs.existsSync(candidate)) {
      return path.dirname(candidate);
    }
  }
  return null;
}

function classifyPlatform(urlStr: string): string {
  const lower = urlStr.toLowerCase();
  if (lower.includes("youtube.com") || lower.includes("youtu.be")) return "YouTube";
  if (lower.includes("tiktok.com")) return "TikTok";
  if (lower.includes("instagram.com") || lower.includes("instagr.am")) return "Instagram";
  if (lower.includes("facebook.com") || lower.includes("fb.watch") || lower.includes("fb.com")) return "Facebook";
  if (lower.includes("x.com") || lower.includes("twitter.com") || lower.includes("t.co")) return "X";
  return "منصة أخرى";
}

function buildQualityOptions(heights: number[]) {
  const std = [2160, 1440, 1080, 720, 480, 360];
  const valid = heights.filter((h) => Number.isFinite(h) && h > 0);
  const available = valid.length > 0 ? std.filter((t) => valid.some((a) => a >= t)) : [1080, 720, 480, 360];
  return [
    { id: "best", label: "أفضل جودة" },
    ...available.map((h) => ({ id: String(h), label: `${h}p` })),
    { id: "audio-mp3", label: "صوت MP3", isAudio: true },
    { id: "audio-m4a", label: "صوت M4A", isAudio: true },
  ];
}

function runCommandCapture(bin: string, args: string[], timeoutMs = 25_000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // Ignore
      }
      reject(new Error("انتهى وقت الفحص؛ حاول مرة أخرى."));
    }, timeoutMs);

    child.stdout?.on("data", (d) => {
      stdout += d.toString("utf8");
    });
    child.stderr?.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

function formatArgsForQuality(quality: string): string[] {
  if (quality === "audio-mp3") {
    return [
      "-f",
      "bestaudio[ext=m4a]/bestaudio",
      "-x",
      "--audio-format",
      "mp3",
      "--audio-quality",
      "5",
      "--postprocessor-args",
      "ffmpeg:-threads 0",
    ];
  }
  if (quality === "audio-m4a") {
    // Native M4A/AAC stream — zero FFmpeg re-encoding!
    return ["-f", "bestaudio[ext=m4a]/bestaudio[acodec^=mp4a]/bestaudio"];
  }
  if (quality === "best") {
    return ["-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b", "--merge-output-format", "mp4"];
  }
  const h = Number.parseInt(quality, 10);
  if (Number.isFinite(h) && h > 0) {
    return [
      "-f",
      `bv*[height<=${h}][ext=mp4]+ba[ext=m4a]/b[height<=${h}][ext=mp4]/bv*[height<=${h}]+ba/b[height<=${h}]/b`,
      "--merge-output-format",
      "mp4",
    ];
  }
  return ["-f", "bv*+ba/b", "--merge-output-format", "mp4"];
}

let cachedPcActivationOkAt = 0;

function firstNonNull<T>(promises: Array<Promise<T | null>>): Promise<T | null> {
  return new Promise((resolve) => {
    if (promises.length === 0) {
      resolve(null);
      return;
    }
    let settled = false;
    let remaining = promises.length;
    for (const p of promises) {
      p.then((val) => {
        if (settled) return;
        if (val !== null) {
          settled = true;
          resolve(val);
          return;
        }
        remaining -= 1;
        if (remaining === 0) resolve(null);
      }).catch(() => {
        if (settled) return;
        remaining -= 1;
        if (remaining === 0) resolve(null);
      });
    }
  });
}

async function fetchDirectPlatformPreview(url: string): Promise<{
  ok: boolean;
  title?: string;
  duration?: number | null;
  thumbnail?: string;
  uploader?: string;
  uploaderUrl?: string;
  platform?: string;
  resolvedUrl?: string;
  heights?: number[];
  possiblySensitive?: boolean | null;
  ageRestricted?: boolean | null;
} | null> {
  const plat = classifyPlatform(url);
  try {
    if (plat === "YouTube") {
      const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, {
        signal: AbortSignal.timeout(2500),
      });
      if (!r.ok) return null;
      const d = (await r.json()) as { title?: string; author_name?: string; author_url?: string; thumbnail_url?: string };
      if (!d.title) return null;
      return {
        ok: true,
        title: d.title,
        uploader: d.author_name || "",
        uploaderUrl: d.author_url,
        thumbnail: d.thumbnail_url || "",
        platform: "YouTube",
        resolvedUrl: url,
      };
    }
    if (plat === "TikTok") {
      const r = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`, {
        signal: AbortSignal.timeout(2800),
      });
      if (!r.ok) return null;
      const j = (await r.json()) as {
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
      if (j.code !== 0 || !j.data) return null;
      return {
        ok: true,
        title: j.data.title || "فيديو TikTok",
        duration: typeof j.data.duration === "number" && j.data.duration > 0 ? j.data.duration : null,
        thumbnail: j.data.cover || j.data.origin_cover || "",
        uploader: j.data.author?.nickname || j.data.author?.unique_id || "",
        uploaderUrl: j.data.author?.unique_id ? `https://www.tiktok.com/@${j.data.author.unique_id}` : undefined,
        platform: "TikTok",
        resolvedUrl: url,
        heights: j.data.hdplay ? [1080, 720, 480] : [720, 480, 360],
        ageRestricted: j.data.nsfw === true ? true : null,
      };
    }
    if (plat === "X") {
      const parsed = new URL(url);
      const match = parsed.pathname.match(/\/([^/]+)\/status\/(\d+)/i);
      if (!match) return null;
      const r = await fetch(`https://api.fxtwitter.com/${match[1]}/status/${match[2]}`, {
        signal: AbortSignal.timeout(2500),
      });
      if (!r.ok) return null;
      const j = (await r.json()) as {
        tweet?: {
          text?: string;
          possibly_sensitive?: boolean;
          author?: { name?: string; screen_name?: string };
          media?: { videos?: Array<{ thumbnail_url?: string; duration?: number; height?: number }> };
        };
      };
      const t = j.tweet;
      if (!t) return null;
      const v = t.media?.videos?.[0];
      return {
        ok: true,
        title: (t.text || "فيديو X").replace(/https?:\/\/t\.co\/\S+/g, "").trim() || "فيديو X",
        duration: typeof v?.duration === "number" && v.duration > 0 ? v.duration : null,
        thumbnail: v?.thumbnail_url || "",
        uploader: t.author?.name || t.author?.screen_name || "",
        uploaderUrl: t.author?.screen_name ? `https://x.com/${t.author.screen_name}` : undefined,
        platform: "X",
        resolvedUrl: url,
        heights: typeof v?.height === "number" && v.height > 0 ? [v.height] : [],
        possiblySensitive: t.possibly_sensitive === true ? true : null,
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function checkPcActivationFast(deviceId: string): Promise<{ ok: boolean; error?: string }> {
  if (Date.now() - cachedPcActivationOkAt < 30_000) {
    // Verify silently in the background so revocation still takes effect promptly
    void fetch(`${API_BASE_URL}/api/activation/status?deviceId=${encodeURIComponent(deviceId)}&_t=${Date.now()}`, {
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) return;
        const d = (await r.json()) as { enabled?: boolean; state?: { activated?: boolean } };
        if (d.enabled && !d.state?.activated) cachedPcActivationOkAt = 0;
        else cachedPcActivationOkAt = Date.now();
      })
      .catch(() => undefined);
    return { ok: true };
  }
  try {
    const actRes = await fetch(
      `${API_BASE_URL}/api/activation/status?deviceId=${encodeURIComponent(deviceId)}&_t=${Date.now()}`,
      { signal: AbortSignal.timeout(4500), cache: "no-store" },
    );
    if (!actRes.ok) {
      return { ok: false, error: "تعذّر التحقق من تفعيل الجهاز. تأكد من الاتصال بالإنترنت." };
    }
    const actData = (await actRes.json()) as {
      enabled?: boolean;
      message?: string;
      state?: { activated?: boolean; status?: string };
    };
    if (!actData.enabled || actData.state?.activated) {
      cachedPcActivationOkAt = Date.now();
      return { ok: true };
    }
    cachedPcActivationOkAt = 0;
    return {
      ok: false,
      error:
        actData.state?.status === "blocked"
          ? "تم إيقاف هذا الجهاز من التحميل بواسطة الإدارة."
          : actData.message || "يجب تسجيل رقم هاتفك والتفعيل عبر واتساب قبل التحميل.",
    };
  } catch {
    return { ok: false, error: "تعذّر التحقق من تفعيل الجهاز. تأكد من الاتصال بالإنترنت." };
  }
}

type OtaMeta = {
  buildId: string;
  shellMainSha256: string;
  shellPreloadSha256: string;
  rendererSha256: string;
  htmlSha256: string;
  appliedAt: string;
};

type PendingInstallerMeta = {
  buildId: string;
  version: string;
  mainSha256: string;
  preloadSha256: string;
  installerSha256: string;
  filePath: string;
  downloadedAt: string;
};

export type AppUpdateStatus = {
  status: "idle" | "checking" | "up-to-date" | "downloading" | "ota-ready" | "installer-ready" | "error";
  progress?: number;
  message?: string;
  buildId?: string;
  version?: string;
  checkedAt?: string;
};

const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
let updateCheckInFlight = false;
let installerAlreadyLaunched = false;
let currentUpdateStatus: AppUpdateStatus = { status: "idle" };
let activeOtaMeta: OtaMeta | null = null;
let pendingInstallerMeta: PendingInstallerMeta | null = null;

function getBundledHtmlPath(): string {
  return path.join(__dirname, "..", "renderer", "index.html");
}

function getBundledIconPath(): string {
  return path.join(__dirname, "..", "assets", "icon.png");
}

function getOtaCurrentDir(): string {
  return path.join(app.getPath("userData"), "ota", "current");
}

function getUpdatesDir(): string {
  return path.join(app.getPath("userData"), "updates");
}

function readShellBuildMeta(): DesktopBuildMeta {
  const metaPath = path.join(__dirname, "build-meta.json");
  try {
    if (fs.existsSync(metaPath)) {
      const parsed = JSON.parse(fs.readFileSync(metaPath, "utf8")) as Partial<DesktopBuildMeta>;
      return {
        version: typeof parsed.version === "string" ? parsed.version : app.getVersion(),
        commitSha: typeof parsed.commitSha === "string" ? parsed.commitSha : "local",
        builtAt: typeof parsed.builtAt === "string" ? parsed.builtAt : "",
        mainSha256: typeof parsed.mainSha256 === "string" ? parsed.mainSha256 : "",
        preloadSha256: typeof parsed.preloadSha256 === "string" ? parsed.preloadSha256 : "",
        rendererSha256: typeof parsed.rendererSha256 === "string" ? parsed.rendererSha256 : "",
        htmlSha256: typeof parsed.htmlSha256 === "string" ? parsed.htmlSha256 : "",
      };
    }
  } catch {
    // Fall back to empty hashes
  }
  return {
    version: app.getVersion(),
    commitSha: "local",
    builtAt: "",
    mainSha256: "",
    preloadSha256: "",
    rendererSha256: "",
    htmlSha256: "",
  };
}

function clearOtaCurrentDir(): void {
  activeOtaMeta = null;
  try {
    fs.rmSync(getOtaCurrentDir(), { recursive: true, force: true });
  } catch {
    // Ignore cleanup error
  }
}

function resolveInitialRendererHtmlPath(): { htmlPath: string; fromOta: boolean } {
  const shellMeta = readShellBuildMeta();
  const otaDir = getOtaCurrentDir();
  const metaPath = path.join(otaDir, "ota-meta.json");
  const htmlPath = path.join(otaDir, "renderer", "index.html");
  const jsPath = path.join(otaDir, "dist", "renderer.js");

  try {
    if (fs.existsSync(metaPath) && fs.existsSync(htmlPath) && fs.existsSync(jsPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as OtaMeta;
      const sameShell =
        meta.shellMainSha256 === shellMeta.mainSha256 && meta.shellPreloadSha256 === shellMeta.preloadSha256;
      const htmlHashOk =
        isValidSha256Hex(meta.htmlSha256) &&
        sha256Buffer(fs.readFileSync(htmlPath)).toLowerCase() === meta.htmlSha256.toLowerCase();
      const jsHashOk =
        isValidSha256Hex(meta.rendererSha256) &&
        sha256Buffer(fs.readFileSync(jsPath)).toLowerCase() === meta.rendererSha256.toLowerCase();

      if (sameShell && htmlHashOk && jsHashOk) {
        activeOtaMeta = meta;
        return { htmlPath, fromOta: true };
      }
      clearOtaCurrentDir();
    }
  } catch {
    clearOtaCurrentDir();
  }
  return { htmlPath: getBundledHtmlPath(), fromOta: false };
}

function loadPendingInstallerMeta(): PendingInstallerMeta | null {
  const metaPath = path.join(getUpdatesDir(), "pending-installer.json");
  const shellMeta = readShellBuildMeta();
  try {
    if (!fs.existsSync(metaPath)) return null;
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as PendingInstallerMeta;
    const alreadyApplied =
      Boolean(shellMeta.mainSha256) &&
      meta.mainSha256 === shellMeta.mainSha256 &&
      meta.preloadSha256 === shellMeta.preloadSha256;
    if (alreadyApplied || !meta.filePath || !fs.existsSync(meta.filePath)) {
      try {
        if (meta.filePath && fs.existsSync(meta.filePath)) fs.unlinkSync(meta.filePath);
        fs.unlinkSync(metaPath);
      } catch {
        // Ignore cleanup failure
      }
      return null;
    }
    return meta;
  } catch {
    return null;
  }
}

function emitUpdateStatus(next: AppUpdateStatus): void {
  currentUpdateStatus = next;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("app-update:status", next);
  }
}

async function fetchAllowedAsset(urlStr: string, timeoutMs: number): Promise<Response> {
  let currentUrl = urlStr;
  for (let hops = 0; hops < 6; hops += 1) {
    if (!isAllowedDesktopAssetUrl(currentUrl)) {
      throw new Error("رابط التحديث غير موثوق.");
    }
    const res = await fetch(currentUrl, {
      redirect: "manual",
      headers: { "User-Agent": "AwwadDownload-PC-AutoUpdater/1.0" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error("إعادة توجيه غير مكتملة أثناء تحميل التحديث.");
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  }
  throw new Error("تجاوز عدد إعادة التوجيه أثناء تحميل التحديث.");
}

async function downloadVerifiedBuffer(urlStr: string, expectedSha256: string, timeoutMs = 30_000): Promise<Buffer> {
  const res = await fetchAllowedAsset(urlStr, timeoutMs);
  const buf = Buffer.from(await res.arrayBuffer());
  const actual = sha256Buffer(buf).toLowerCase();
  if (!isValidSha256Hex(expectedSha256) || actual !== expectedSha256.toLowerCase()) {
    throw new Error("فشل التحقق من سلامة ملف التحديث (SHA-256).");
  }
  return buf;
}

async function downloadVerifiedInstaller(
  urlStr: string,
  destPath: string,
  expectedSha256: string,
  expectedSize: number,
  onProgress: (pct: number) => void,
): Promise<void> {
  const res = await fetchAllowedAsset(urlStr, 180_000);
  const totalBytes = Number(res.headers.get("content-length") || expectedSize || 0);
  if (!res.body) throw new Error("تعذّر قراءة بيانات ملف التثبيت.");

  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp`;
  const writer = fs.createWriteStream(tmpPath);
  const hash = crypto.createHash("sha256");
  let downloaded = 0;
  let lastPct = -1;

  try {
    const reader = res.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      hash.update(value);
      downloaded += value.byteLength;
      if (!writer.write(value)) {
        await new Promise<void>((resolve) => writer.once("drain", resolve));
      }
      if (totalBytes > 0) {
        const pct = Math.min(99, Math.round((downloaded / totalBytes) * 100));
        if (pct >= lastPct + 2 || pct === 99) {
          lastPct = pct;
          onProgress(pct);
        }
      }
    }
    await new Promise<void>((resolve, reject) => {
      writer.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });

    const actualSha = hash.digest("hex").toLowerCase();
    if (!isValidSha256Hex(expectedSha256) || actualSha !== expectedSha256.toLowerCase()) {
      throw new Error("فشل التحقق من سلامة مثبت التحديث (SHA-256).");
    }
    if (expectedSize > 0 && downloaded !== expectedSize) {
      throw new Error("حجم ملف التحديث غير مطابق.");
    }
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    try {
      writer.destroy();
    } catch {
      // Ignore
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore
    }
    throw err;
  }
}

function showUpdateNotification(title: string, body: string): void {
  try {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  } catch {
    // Ignore OS notification errors
  }
}

async function checkAndApplyDesktopUpdate(source: "auto" | "manual"): Promise<AppUpdateStatus> {
  if (updateCheckInFlight) return currentUpdateStatus;
  updateCheckInFlight = true;
  if (source === "manual") {
    emitUpdateStatus({ status: "checking", message: "جارٍ فحص التحديثات الجديدة..." });
  }
  try {
    const res = await fetch(`${API_BASE_URL}/api/desktop/updates?_t=${Date.now()}`, {
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      signal: AbortSignal.timeout(12_000),
    });
    if (res.status === 404) {
      const upToDate: AppUpdateStatus = {
        status: "up-to-date",
        version: app.getVersion(),
        message: "البرنامج محدّث إلى أحدث إصدار.",
        checkedAt: new Date().toISOString(),
      };
      emitUpdateStatus(upToDate);
      return upToDate;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const manifest = (await res.json()) as DesktopUpdateManifest;
    const shellMeta = readShellBuildMeta();
    const decision = decideDesktopUpdateAction({
      shellMeta,
      activeOtaRendererSha256: activeOtaMeta?.rendererSha256,
      activeOtaHtmlSha256: activeOtaMeta?.htmlSha256,
      manifest,
    });

    if (decision.kind === "none") {
      const upToDate: AppUpdateStatus = {
        status: "up-to-date",
        buildId: manifest.buildId,
        version: manifest.version,
        message: "البرنامج محدّث إلى أحدث إصدار ✓",
        checkedAt: new Date().toISOString(),
      };
      emitUpdateStatus(upToDate);
      return upToDate;
    }

    if (decision.kind === "installer") {
      if (process.platform !== "win32") {
        const info: AppUpdateStatus = {
          status: "up-to-date",
          message: "يتوفر تحديث خاص بنظام Windows.",
          checkedAt: new Date().toISOString(),
        };
        emitUpdateStatus(info);
        return info;
      }

      if (pendingInstallerMeta && pendingInstallerMeta.buildId === manifest.buildId && fs.existsSync(pendingInstallerMeta.filePath)) {
        const ready: AppUpdateStatus = {
          status: "installer-ready",
          buildId: manifest.buildId,
          version: manifest.version,
          progress: 100,
          message: "يتوفر تحديث جديد جاهز — سيُثبَّت تلقائيًا عند إغلاق البرنامج أو اضغط للتثبيت الآن.",
          checkedAt: new Date().toISOString(),
        };
        emitUpdateStatus(ready);
        return ready;
      }

      const destPath = path.join(getUpdatesDir(), "AwwadDownload-PC-Setup.exe");
      emitUpdateStatus({
        status: "downloading",
        buildId: manifest.buildId,
        version: manifest.version,
        progress: 1,
        message: "جارٍ تحميل تحديث جديد للبرنامج تلقائيًا في الخلفية...",
      });

      await downloadVerifiedInstaller(
        manifest.installerUrl,
        destPath,
        manifest.installerSha256,
        Number(manifest.installerSize || 0),
        (pct) => {
          emitUpdateStatus({
            status: "downloading",
            buildId: manifest.buildId,
            version: manifest.version,
            progress: pct,
            message: `جارٍ تحميل التحديث الجديد... ${pct}%`,
          });
        },
      );

      pendingInstallerMeta = {
        buildId: manifest.buildId,
        version: manifest.version,
        mainSha256: manifest.mainSha256,
        preloadSha256: manifest.preloadSha256,
        installerSha256: manifest.installerSha256,
        filePath: destPath,
        downloadedAt: new Date().toISOString(),
      };
      fs.mkdirSync(getUpdatesDir(), { recursive: true });
      fs.writeFileSync(
        path.join(getUpdatesDir(), "pending-installer.json"),
        JSON.stringify(pendingInstallerMeta, null, 2),
        "utf8",
      );

      const ready: AppUpdateStatus = {
        status: "installer-ready",
        buildId: manifest.buildId,
        version: manifest.version,
        progress: 100,
        message: "تم تحميل التحديث الجديد — اضغط «تثبيت وإعادة التشغيل» أو سيُثبَّت تلقائيًا عند الإغلاق.",
        checkedAt: new Date().toISOString(),
      };
      emitUpdateStatus(ready);
      showUpdateNotification("تحديث جديد جاهز — عواد تحميل للكمبيوتر", "تم تحميل التحديث تلقائيًا وسيُثبَّت عند إغلاق البرنامج.");
      return ready;
    }

    // Instant lightweight OTA update (renderer.js + index.html)
    emitUpdateStatus({
      status: "downloading",
      buildId: manifest.buildId,
      version: manifest.version,
      progress: 35,
      message: "جارٍ تنزيل تحديث سريع للواجهة...",
    });
    const [jsBuf, htmlBuf] = await Promise.all([
      downloadVerifiedBuffer(manifest.otaBundleUrl, manifest.otaBundleSha256, 25_000),
      downloadVerifiedBuffer(manifest.otaHtmlUrl, manifest.otaHtmlSha256, 25_000),
    ]);

    const otaDir = getOtaCurrentDir();
    const otaRendererDir = path.join(otaDir, "renderer");
    const otaDistDir = path.join(otaDir, "dist");
    const otaAssetsDir = path.join(otaDir, "assets");
    fs.mkdirSync(otaRendererDir, { recursive: true });
    fs.mkdirSync(otaDistDir, { recursive: true });
    fs.mkdirSync(otaAssetsDir, { recursive: true });

    const iconSrc = getBundledIconPath();
    if (fs.existsSync(iconSrc)) {
      fs.copyFileSync(iconSrc, path.join(otaAssetsDir, "icon.png"));
    }
    fs.writeFileSync(path.join(otaDistDir, "renderer.js"), jsBuf);
    fs.writeFileSync(path.join(otaRendererDir, "index.html"), htmlBuf);

    const nextOtaMeta: OtaMeta = {
      buildId: manifest.buildId,
      shellMainSha256: shellMeta.mainSha256,
      shellPreloadSha256: shellMeta.preloadSha256,
      rendererSha256: manifest.otaBundleSha256.toLowerCase(),
      htmlSha256: manifest.otaHtmlSha256.toLowerCase(),
      appliedAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(otaDir, "ota-meta.json"), JSON.stringify(nextOtaMeta, null, 2), "utf8");
    activeOtaMeta = nextOtaMeta;

    const ready: AppUpdateStatus = {
      status: "ota-ready",
      buildId: manifest.buildId,
      version: manifest.version,
      progress: 100,
      message: "تم تنزيل تحديث جديد بنجاح — اضغط «تطبيق التحديث الآن» لتفعيله فورًا.",
      checkedAt: new Date().toISOString(),
    };
    emitUpdateStatus(ready);
    showUpdateNotification("تحديث جديد جاهز — عواد تحميل للكمبيوتر", "اضغط لتطبيق التحديث فورًا بدون إعادة تثبيت.");
    return ready;
  } catch (err) {
    const failed: AppUpdateStatus = {
      status: "error",
      message: err instanceof Error ? `تعذّر فحص التحديثات: ${err.message}` : "تعذّر فحص التحديثات.",
      checkedAt: new Date().toISOString(),
    };
    if (source === "manual") emitUpdateStatus(failed);
    return failed;
  } finally {
    updateCheckInFlight = false;
  }
}

function launchPendingSilentInstaller(forceRunAfter: boolean): boolean {
  if (process.platform !== "win32" || !pendingInstallerMeta || installerAlreadyLaunched) return false;
  if (!pendingInstallerMeta.filePath || !fs.existsSync(pendingInstallerMeta.filePath)) return false;
  try {
    const args = forceRunAfter ? ["/S", "--force-run"] : ["/S"];
    const child = spawn(pendingInstallerMeta.filePath, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();
    installerAlreadyLaunched = true;
    return true;
  } catch {
    return false;
  }
}

function createWindow() {
  const iconPath = getBundledIconPath();
  const { htmlPath, fromOta } = resolveInitialRendererHtmlPath();
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 780,
    minHeight: 620,
    title: "عواد تحميل للكمبيوتر",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: "#F4F6F4",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  if (fromOta) {
    mainWindow.webContents.once("did-fail-load", () => {
      clearOtaCurrentDir();
      if (mainWindow && !mainWindow.isDestroyed()) {
        void mainWindow.loadFile(getBundledHtmlPath());
      }
    });
  }

  void mainWindow.loadFile(htmlPath);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId("com.awwad.download.pc");
    pendingInstallerMeta = loadPendingInstallerMeta();
    createWindow();
    if (pendingInstallerMeta) {
      emitUpdateStatus({
        status: "installer-ready",
        buildId: pendingInstallerMeta.buildId,
        version: pendingInstallerMeta.version,
        progress: 100,
        message: "تم تحميل التحديث الجديد — اضغط «تثبيت وإعادة التشغيل» أو سيُثبَّت تلقائيًا عند الإغلاق.",
      });
    }
    setTimeout(() => void checkAndApplyDesktopUpdate("auto"), 4000);
    setInterval(() => void checkAndApplyDesktopUpdate("auto"), UPDATE_CHECK_INTERVAL_MS);
  });

  app.on("before-quit", () => {
    if (pendingInstallerMeta && !activeDownloadProc && !installerAlreadyLaunched) {
      launchPendingSilentInstaller(false);
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

// ============================
// IPC HANDLERS
// ============================

ipcMain.handle("app:getBootstrap", async () => {
  const settings = readLocalSettings();
  let engineVersion = "";
  try {
    const res = await runCommandCapture(getYtdlpPath(), ["--version"], 6000);
    if (res.code === 0) engineVersion = res.stdout.trim();
  } catch {
    engineVersion = "";
  }
  return {
    apiBaseUrl: API_BASE_URL,
    appVersion: app.getVersion(),
    deviceId: settings.deviceId,
    downloadDir: settings.downloadDir,
    browserCookies: settings.browserCookies,
    history: settings.history,
    engineVersion,
  };
});

ipcMain.handle("app:readClipboard", () => clipboard.readText() || "");

ipcMain.handle("app:openExternal", async (_e, url: string) => {
  if (typeof url === "string" && /^https?:\/\//i.test(url)) {
    await shell.openExternal(url);
  }
});

ipcMain.handle("app:openDownloadDir", async () => {
  const settings = readLocalSettings();
  fs.mkdirSync(settings.downloadDir, { recursive: true });
  await shell.openPath(settings.downloadDir);
});

ipcMain.handle("app:chooseDownloadDir", async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    title: "اختر مجلد حفظ الفيديوهات",
    properties: ["openDirectory", "createDirectory"],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const settings = readLocalSettings();
  settings.downloadDir = res.filePaths[0];
  writeLocalSettings(settings);
  return settings.downloadDir;
});

ipcMain.handle("app:setBrowserCookies", (_e, value: "none" | "chrome" | "edge" | "firefox") => {
  const settings = readLocalSettings();
  settings.browserCookies = value === "chrome" || value === "edge" || value === "firefox" ? value : "none";
  writeLocalSettings(settings);
  return settings.browserCookies;
});

ipcMain.handle("app:openFile", async (_e, filePath: string) => {
  if (typeof filePath === "string" && fs.existsSync(filePath)) {
    await shell.openPath(filePath);
    return true;
  }
  return false;
});

ipcMain.handle("app:showInFolder", (_e, filePath: string) => {
  if (typeof filePath === "string" && fs.existsSync(filePath)) {
    shell.showItemInFolder(filePath);
    return true;
  }
  return false;
});

ipcMain.handle("app:deleteHistoryItem", (_e, id: string, deleteFile = false) => {
  const settings = readLocalSettings();
  const target = settings.history.find((h) => h.id === id);
  if (deleteFile && target?.filePath && fs.existsSync(target.filePath)) {
    try {
      fs.unlinkSync(target.filePath);
    } catch {
      // Ignore file removal error
    }
  }
  settings.history = settings.history.filter((h) => h.id !== id);
  writeLocalSettings(settings);
  return settings.history;
});

ipcMain.handle("app:notify", (_e, payload: { title: string; body: string }) => {
  if (!Notification.isSupported()) return false;
  const iconPath = path.join(__dirname, "..", "assets", "icon.png");
  const n = new Notification({
    title: payload.title || "عواد تحميل للكمبيوتر",
    body: payload.body || "",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
  });
  n.show();
  return true;
});

ipcMain.handle("admin:getSession", () => {
  const settings = readLocalSettings();
  if (!settings.adminSessionEnc) return null;
  try {
    let rawJson = settings.adminSessionEnc;
    if (rawJson.startsWith("enc:")) {
      const buf = Buffer.from(rawJson.slice(4), "base64");
      rawJson = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : "";
    }
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as { token?: string; email?: string; expiresAt?: string };
    if (!parsed.token || !parsed.email || !parsed.expiresAt) return null;
    if (Date.parse(parsed.expiresAt) <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
});

ipcMain.handle("admin:saveSession", (_e, session: { token: string; email: string; expiresAt: string }) => {
  const settings = readLocalSettings();
  const json = JSON.stringify(session);
  settings.adminSessionEnc = safeStorage.isEncryptionAvailable()
    ? `enc:${safeStorage.encryptString(json).toString("base64")}`
    : json;
  writeLocalSettings(settings);
  return true;
});

ipcMain.handle("admin:clearSession", () => {
  const settings = readLocalSettings();
  delete settings.adminSessionEnc;
  writeLocalSettings(settings);
  return true;
});

ipcMain.handle("video:inspect", async (_e, rawUrl: string) => {
  const url = String(rawUrl || "").trim();
  if (!/^https?:\/\//i.test(url)) {
    return { ok: false, error: "أدخل رابط فيديو صالح يبدأ بـ https://" };
  }

  // 0ms content safety check on raw URL before any network request
  const initialSafety = checkContentSafety({ url });
  if (initialSafety.blocked) {
    return { ok: false, blocked: true, error: INAPPROPRIATE_CONTENT_MESSAGE };
  }

  const liveConfig = await getLiveControlConfig();
  const initialPlatform = classifyPlatform(url);
  if (
    (initialPlatform === "YouTube" ||
      initialPlatform === "TikTok" ||
      initialPlatform === "Instagram" ||
      initialPlatform === "Facebook" ||
      initialPlatform === "X") &&
    liveConfig.enabledPlatforms[initialPlatform] === false
  ) {
    return {
      ok: false,
      policyBlocked: true,
      error: `تم إيقاف التحميل من ${initialPlatform} مؤقتًا بواسطة إدارة التطبيق.`,
    };
  }

  if (liveConfig.videoPolicy.enabled && !liveConfig.videoPolicy.allowVideo && !liveConfig.videoPolicy.allowAudio) {
    return {
      ok: false,
      policyBlocked: true,
      error: "تم إيقاف التحميل مؤقتًا من إدارة التطبيق.",
    };
  }

  const urlPolicy = evaluateVideoPolicy({ url, stage: "url_only" }, liveConfig.videoPolicy);
  if (!urlPolicy.allowed) {
    return { ok: false, policyBlocked: true, error: urlPolicy.reason };
  }

  // Fast parallel race: direct platform preview APIs vs Cloud Run /api/inspect
  try {
    type InspectPayload = {
      ok?: boolean;
      blocked?: boolean;
      blockReason?: string;
      policyBlocked?: boolean;
      policyReason?: string;
      title?: string;
      description?: string;
      duration?: number | null;
      thumbnail?: string;
      uploader?: string;
      uploaderUrl?: string;
      platform?: string;
      resolvedUrl?: string;
      heights?: number[];
      isFamilyFriendly?: boolean | null;
      possiblySensitive?: boolean | null;
      ageRestricted?: boolean | null;
    };
    const cloudPromise: Promise<InspectPayload | null> = fetch(
      `${API_BASE_URL}/api/inspect?url=${encodeURIComponent(url)}`,
      { signal: AbortSignal.timeout(3500) },
    )
      .then(async (r) => (r.ok ? ((await r.json()) as InspectPayload) : null))
      .catch(() => null);
    const data = await firstNonNull<InspectPayload>([
      fetchDirectPlatformPreview(url),
      cloudPromise,
    ]);
    if (data) {
      if (data.blocked) {
        return { ok: false, blocked: true, error: data.blockReason || INAPPROPRIATE_CONTENT_MESSAGE };
      }
      if (data.policyBlocked) {
        return { ok: false, policyBlocked: true, error: data.policyReason || "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا." };
      }
      const metaSafety = checkContentSafety({
        url,
        resolvedUrl: data.resolvedUrl,
        title: data.title,
        description: data.description,
        uploader: data.uploader,
        isFamilyFriendly: data.isFamilyFriendly,
        possiblySensitive: data.possiblySensitive,
        ageRestricted: data.ageRestricted,
      });
      if (metaSafety.blocked) {
        return { ok: false, blocked: true, error: INAPPROPRIATE_CONTENT_MESSAGE };
      }
      const metaPolicy = evaluateVideoPolicy(
        {
          url,
          resolvedUrl: data.resolvedUrl,
          uploaderUrl: data.uploaderUrl,
          title: data.title,
          description: data.description,
          uploader: data.uploader,
          duration: data.duration ?? null,
          stage: data.title || data.description || data.uploader || data.uploaderUrl ? "full" : "url_only",
        },
        liveConfig.videoPolicy,
      );
      if (!metaPolicy.allowed) {
        return { ok: false, policyBlocked: true, error: metaPolicy.reason };
      }
      if (data.ok && data.title) {
        return {
          ok: true,
          video: {
            title: data.title,
            duration: data.duration ?? null,
            thumbnail: data.thumbnail || "",
            uploader: data.uploader || "",
            platform: data.platform || classifyPlatform(data.resolvedUrl || url),
            resolvedUrl: data.resolvedUrl || url,
            qualities: buildQualityOptions(Array.isArray(data.heights) ? data.heights : []),
          },
        };
      }
    }
  } catch {
    // Fall back to local yt-dlp inspection
  }

  // Fallback: local yt-dlp metadata inspection
  const settings = readLocalSettings();
  const args = [
    "--dump-single-json",
    "--no-playlist",
    "--no-warnings",
    "--skip-download",
    "--socket-timeout",
    "8",
    "--extractor-retries",
    "1",
  ];
  if (settings.browserCookies !== "none") {
    args.push("--cookies-from-browser", settings.browserCookies);
  }
  args.push(url);

  try {
    const res = await runCommandCapture(getYtdlpPath(), args, 20_000);
    if (res.code !== 0) {
      return {
        ok: false,
        error: "تعذّر فحص الرابط. تأكد أن الرابط عام، أو فعّل استيراد الجلسة من Chrome/Edge للمقاطع الخاصة.",
      };
    }
    const info = JSON.parse(res.stdout) as {
      title?: string;
      description?: string;
      uploader?: string;
      uploader_url?: string;
      channel_url?: string;
      thumbnail?: string;
      duration?: number;
      is_live?: boolean;
      webpage_url?: string;
      age_limit?: number;
      formats?: Array<{ height?: number }>;
    };
    const localSafety = checkContentSafety({
      url,
      resolvedUrl: info.webpage_url,
      title: info.title,
      description: info.description,
      uploader: info.uploader,
      ageRestricted: typeof info.age_limit === "number" && info.age_limit >= 18 ? true : null,
    });
    if (localSafety.blocked) {
      return { ok: false, blocked: true, error: INAPPROPRIATE_CONTENT_MESSAGE };
    }
    const localPolicy = evaluateVideoPolicy(
      {
        url,
        resolvedUrl: info.webpage_url,
        uploaderUrl: info.uploader_url || info.channel_url,
        title: info.title,
        description: info.description,
        uploader: info.uploader,
        duration: typeof info.duration === "number" ? info.duration : null,
        isLive: info.is_live === true,
        stage: "full",
      },
      liveConfig.videoPolicy,
    );
    if (!localPolicy.allowed) {
      return { ok: false, policyBlocked: true, error: localPolicy.reason };
    }
    const heights = Array.isArray(info.formats)
      ? info.formats.map((f) => Number(f.height || 0)).filter((n) => n > 0)
      : [];
    return {
      ok: true,
      video: {
        title: info.title || `فيديو من ${classifyPlatform(url)}`,
        duration: typeof info.duration === "number" ? info.duration : null,
        thumbnail: info.thumbnail || "",
        uploader: info.uploader || "",
        platform: classifyPlatform(info.webpage_url || url),
        resolvedUrl: info.webpage_url || url,
        qualities: buildQualityOptions(heights),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "تعذّر فحص الرابط عبر محرك yt-dlp.",
    };
  }
});

ipcMain.handle(
  "video:download",
  async (
    _e,
    params: { url: string; title: string; platform: string; quality: string; duration?: number | null },
  ) => {
    if (activeDownloadProc) {
      return { ok: false, error: "يوجد تحميل جارٍ بالفعل؛ انتظر انتهاءه أو ألغِه أولًا." };
    }

    const safety = checkContentSafety({ url: params.url, title: params.title });
    if (safety.blocked) {
      return { ok: false, blocked: true, error: INAPPROPRIATE_CONTENT_MESSAGE };
    }

    const liveConfig = await getLiveControlConfig();
    if (liveConfig.activationGate?.enabled) {
      const settingsCheck = readLocalSettings();
      const actCheck = await checkPcActivationFast(settingsCheck.deviceId);
      if (!actCheck.ok) {
        return {
          ok: false,
          activationRequired: true,
          error: actCheck.error || "يجب تسجيل رقم هاتفك والتفعيل عبر واتساب قبل التحميل.",
        };
      }
    }

    const isAudio = params.quality.startsWith("audio-");
    const dlPolicy = evaluateVideoPolicy(
      {
        url: params.url,
        title: params.title,
        duration: params.duration ?? null,
        requestedFormat: isAudio ? "audio" : "video",
        stage: "full",
      },
      liveConfig.videoPolicy,
    );
    if (!dlPolicy.allowed) {
      return { ok: false, policyBlocked: true, error: dlPolicy.reason };
    }

    const settings = readLocalSettings();
    fs.mkdirSync(settings.downloadDir, { recursive: true });
    const ffmpegDir = getFfmpegDir();
    const outTemplate = path.join(settings.downloadDir, "%(title).110B [%(id)s].%(ext)s");

    const buildArgs = (extraExtractorArgs?: string): string[] => {
      const out: string[] = [
        "--no-playlist",
        "--newline",
        "--no-warnings",
        "--no-mtime",
        "--socket-timeout",
        "10",
        "--extractor-retries",
        "1",
        "--retries",
        "2",
        "--fragment-retries",
        "2",
        "--concurrent-fragments",
        "8",
        "--http-chunk-size",
        "10M",
        "--buffer-size",
        "32K",
        "--print",
        "after_move:FINAL_PATH:%(filepath)s",
        ...formatArgsForQuality(params.quality),
        "-o",
        outTemplate,
      ];
      if (ffmpegDir) {
        out.push("--ffmpeg-location", ffmpegDir);
      }
      if (settings.browserCookies !== "none") {
        out.push("--cookies-from-browser", settings.browserCookies);
      }
      if (extraExtractorArgs) {
        out.push("--extractor-args", extraExtractorArgs);
      }
      out.push(params.url);
      return out;
    };

    const runOnce = (args: string[]) =>
      new Promise<{ ok: boolean; code: number; finalPath: string; stderrBuf: string; spawnErr?: string }>((resolve) => {
        const proc = spawn(getYtdlpPath(), args, { windowsHide: true });
        activeDownloadProc = proc;
        let finalPath = "";
        let stderrBuf = "";

        const handleLine = (line: string) => {
          const trimmed = line.trim();
          if (trimmed.startsWith("FINAL_PATH:")) {
            finalPath = trimmed.slice("FINAL_PATH:".length).trim();
            return;
          }
          const pctMatch = trimmed.match(/\[download\]\s+([\d.]+)%/);
          if (pctMatch?.[1]) {
            const pct = Math.min(99, Math.max(1, Math.round(Number(pctMatch[1]))));
            mainWindow?.webContents.send("download:progress", { percent: pct, line: trimmed });
          } else if (trimmed.includes("[ExtractAudio]")) {
            mainWindow?.webContents.send("download:progress", { percent: 97, line: "جارٍ تحويل الصوت السريع إلى MP3..." });
          } else if (trimmed.includes("[Merger]")) {
            mainWindow?.webContents.send("download:progress", { percent: 97, line: "جارٍ الدمج والتجهيز النهائي..." });
          }
        };

        proc.stdout?.on("data", (chunk) => {
          for (const line of chunk.toString("utf8").split(/\r?\n/)) {
            if (line) handleLine(line);
          }
        });
        proc.stderr?.on("data", (chunk) => {
          stderrBuf += chunk.toString("utf8");
        });
        proc.on("error", (err) => {
          activeDownloadProc = null;
          resolve({ ok: false, code: 1, finalPath: "", stderrBuf, spawnErr: err.message });
        });
        proc.on("close", (code) => {
          activeDownloadProc = null;
          resolve({ ok: code === 0, code: code ?? 1, finalPath, stderrBuf });
        });
      });

    activeDownloadCanceled = false;
    let attempt = await runOnce(buildArgs());
    if (!attempt.ok && !activeDownloadCanceled && !attempt.spawnErr && classifyPlatform(params.url) === "YouTube") {
      attempt = await runOnce(buildArgs("youtube:player_client=android_vr"));
    }

    if (activeDownloadCanceled) {
      return { ok: false, canceled: true, error: "تم إلغاء التحميل." };
    }
    if (attempt.spawnErr) {
      return { ok: false, error: `تعذّر تشغيل محرك التحميل: ${attempt.spawnErr}` };
    }
    if (!attempt.ok) {
      const cleanErr = attempt.stderrBuf.split(/\r?\n/).filter(Boolean).slice(-2).join(" · ");
      return {
        ok: false,
        error: cleanErr
          ? `تعذّر إكمال التحميل: ${cleanErr.slice(0, 180)}`
          : "تعذّر إكمال التحميل. جرّب تحديث محرك التحميل أو تفعيل جلسة المتصفح.",
      };
    }

    const finalPath = attempt.finalPath;
    let sizeBytes = 0;
    if (finalPath && fs.existsSync(finalPath)) {
      try {
        sizeBytes = fs.statSync(finalPath).size;
      } catch {
        sizeBytes = 0;
      }
    }
    const item: DownloadHistoryItem = {
      id: `dl-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
      title: params.title || (finalPath ? path.basename(finalPath) : "فيديو"),
      sourceUrl: params.url,
      platform: params.platform || classifyPlatform(params.url),
      quality: params.quality,
      filePath: finalPath || settings.downloadDir,
      sizeBytes,
      createdAt: new Date().toISOString(),
      mediaKind: params.quality.startsWith("audio-") ? "audio" : "video",
    };
    const latest = readLocalSettings();
    latest.history = [item, ...latest.history].slice(0, 120);
    writeLocalSettings(latest);
    mainWindow?.webContents.send("download:progress", { percent: 100, line: "اكتمل التحميل!" });
    return { ok: true, item, history: latest.history };
  },
);

ipcMain.handle("video:cancel", () => {
  if (!activeDownloadProc) return false;
  activeDownloadCanceled = true;
  try {
    activeDownloadProc.kill();
  } catch {
    // Ignore
  }
  return true;
});

ipcMain.handle("video:importLocal", async () => {
  if (!mainWindow) return { ok: false, canceled: true };
  const picked = await dialog.showOpenDialog(mainWindow, {
    title: "استيراد فيديو من الكمبيوتر",
    properties: ["openFile"],
    filters: [{ name: "فيديوهات", extensions: ["mp4", "mkv", "webm", "mov", "avi", "m4v"] }],
  });
  if (picked.canceled || !picked.filePaths[0]) {
    return { ok: false, canceled: true };
  }
  const sourcePath = picked.filePaths[0];
  const filename = path.basename(sourcePath);

  // Screen filename BEFORE copying
  const safety = checkContentSafety({ filename, url: sourcePath });
  if (safety.blocked) {
    const err = new ContentSafetyBlockedError(safety.reason, safety.category);
    return { ok: false, blocked: true, error: err.message };
  }

  const liveConfig = await getLiveControlConfig();
  if (liveConfig.activationGate?.enabled) {
    const settingsCheck = readLocalSettings();
    try {
      const actRes = await fetch(
        `${API_BASE_URL}/api/activation/status?deviceId=${encodeURIComponent(settingsCheck.deviceId)}&_t=${Date.now()}`,
        { signal: AbortSignal.timeout(8000), cache: "no-store" },
      );
      if (actRes.ok) {
        const actData = (await actRes.json()) as {
          enabled?: boolean;
          message?: string;
          state?: { activated?: boolean; status?: string };
        };
        if (actData.enabled && !actData.state?.activated) {
          return {
            ok: false,
            activationRequired: true,
            error:
              actData.state?.status === "blocked"
                ? "تم إيقاف هذا الجهاز من التحميل بواسطة الإدارة."
                : actData.message || "يجب تسجيل رقم هاتفك والتفعيل عبر واتساب قبل الاستيراد أو التحميل.",
          };
        }
      } else {
        return { ok: false, activationRequired: true, error: "تعذّر التحقق من تفعيل الجهاز. تأكد من الاتصال بالإنترنت." };
      }
    } catch {
      return { ok: false, activationRequired: true, error: "تعذّر التحقق من تفعيل الجهاز. تأكد من الاتصال بالإنترنت." };
    }
  }

  const importPolicy = evaluateVideoPolicy(
    { filename, url: sourcePath, requestedFormat: "video", stage: "full" },
    liveConfig.videoPolicy,
  );
  if (!importPolicy.allowed) {
    return { ok: false, policyBlocked: true, error: importPolicy.reason };
  }

  const settings = readLocalSettings();
  fs.mkdirSync(settings.downloadDir, { recursive: true });
  const destPath = path.join(settings.downloadDir, `${Date.now().toString(36)}-${filename}`);
  fs.copyFileSync(sourcePath, destPath);
  const sizeBytes = fs.statSync(destPath).size;

  const item: DownloadHistoryItem = {
    id: `imp-${Date.now().toString(36)}`,
    title: filename.replace(/\.[^.]+$/, ""),
    sourceUrl: "local-import",
    platform: "الكمبيوتر",
    quality: "الملف الأصلي",
    filePath: destPath,
    sizeBytes,
    createdAt: new Date().toISOString(),
    mediaKind: "video",
  };
  settings.history = [item, ...settings.history].slice(0, 120);
  writeLocalSettings(settings);
  return { ok: true, item, history: settings.history };
});

ipcMain.handle("engine:update", async () => {
  try {
    const userBinDir = path.join(app.getPath("userData"), "bin");
    fs.mkdirSync(userBinDir, { recursive: true });
    const targetName = process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
    const downloadUrl =
      process.platform === "win32"
        ? "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
        : "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp";

    const res = await fetch(downloadUrl, { signal: AbortSignal.timeout(45_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    const dest = path.join(userBinDir, targetName);
    fs.writeFileSync(dest, bytes, { mode: 0o755 });
    const ver = await runCommandCapture(dest, ["--version"], 8000);
    return { ok: true, version: ver.stdout.trim() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "تعذّر تحديث محرك yt-dlp." };
  }
});

ipcMain.handle("app-update:getStatus", () => currentUpdateStatus);

ipcMain.handle("app-update:check", async () => {
  return await checkAndApplyDesktopUpdate("manual");
});

ipcMain.handle("app-update:apply", () => {
  if (currentUpdateStatus.status === "ota-ready") {
    const otaHtml = path.join(getOtaCurrentDir(), "renderer", "index.html");
    if (mainWindow && !mainWindow.isDestroyed() && fs.existsSync(otaHtml)) {
      void mainWindow.loadFile(otaHtml);
      return { ok: true, applied: "ota" };
    }
    return { ok: false, error: "ملفات التحديث غير موجودة." };
  }
  if (currentUpdateStatus.status === "installer-ready" && pendingInstallerMeta) {
    const launched = launchPendingSilentInstaller(true);
    if (launched) {
      setTimeout(() => app.quit(), 250);
      return { ok: true, applied: "installer" };
    }
    return { ok: false, error: "تعذّر تشغيل مثبّت التحديث التلقائي." };
  }
  return { ok: false, error: "لا يوجد تحديث جاهز للتطبيق حاليًا." };
});
