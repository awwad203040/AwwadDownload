import { spawn, type ChildProcess } from "child_process";
import { randomUUID } from "crypto";
import { existsSync, mkdirSync, readdirSync, statSync } from "fs";
import { readdir, stat, unlink } from "fs/promises";
import path from "path";
import os from "os";
import { isIP } from "net";
import type { Express, Request, Response } from "express";
import { resolveFacebookShareUrl } from "./facebook-share-url";

const EXTRACTOR_VALIDATOR = path.resolve(process.env.AWAD_EXTRACTOR_VALIDATOR ?? path.join(process.cwd(), "backend", "validate_url.py"));
const JOB_TTL_MS = 60 * 60 * 1000;
const MAX_ACTIVE_JOBS = 2;
const MAX_VIDEO_SECONDS = 20 * 60;
const MAX_FILE_BYTES = 250 * 1024 * 1024;
const OUTPUT_DIR = process.env.AWAD_DOWNLOAD_DIR || path.join(os.tmpdir(), "awadload-videos");
const PYTHON = process.env.PYTHON_BIN || "python3";

type Job = {
  id: string;
  title: string;
  state: "queued" | "downloading" | "completed" | "failed";
  progress: number;
  filePath?: string;
  createdAt: number;
  error?: string;
  process?: ChildProcess;
};
const jobs = new Map<string, Job>();
const requestsPerMinute = new Map<string, { start: number; count: number }>();

function validUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
    if (isIP(host) || host === "localhost" || /\.(?:localhost|local|internal|lan|home|test)$/.test(host)) return null;
    return url;
  } catch { return null; }
}

function rateLimited(req: Request, res: Response): boolean {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const window = requestsPerMinute.get(ip);
  if (!window || now - window.start > 60_000) requestsPerMinute.set(ip, { start: now, count: 1 });
  else if (window.count >= 12) {
    res.status(429).json({ message: "تم تجاوز عدد الطلبات المؤقت. انتظر دقيقة ثم حاول مجددًا." });
    return true;
  } else window.count += 1;
  return false;
}

function friendlyError(stderr: string): string {
  const text = stderr.toLowerCase();
  if (/instagram|instagr\.am/.test(text) && /(login|sign in|checkpoint|challenge|authentication|http error (?:401|403|404|429)|login_required|empty media response|unable to extract|video info extraction failed)/.test(text)) {
    return "إنستغرام رفض طلب التنزيل أو لم يرسل بيانات الفيديو إلى الخادم. لا يستخدم التطبيق تسجيل الدخول أو ملفات cookies؛ قد يتطلب هذا الرابط صلاحية دخول أو قد يحظر إنستغرام التنزيل من الخادم.";
  }
  if (/private|members.only|subscriber|login required|sign in to confirm|age.restricted/.test(text)) {
    return "يبدو أن الفيديو خاص أو يتطلب تسجيل الدخول. لا يستطيع عواد تحميل تنزيل هذا المحتوى.";
  }
  if (/unsupported url/.test(text)) return "الرابط لا يطابق مستخرج فيديو مدعومًا حاليًا. استخدم رابطًا عامًا من منصة يدعمها yt-dlp.";
  if (/video unavailable|not available|has been removed|could not be found|404/.test(text)) {
    return "الفيديو غير متاح أو أزاله صاحبه. تحقق من الرابط وحاول مرة أخرى.";
  }
  if (/geo|country|region/.test(text)) return "الفيديو غير متاح في منطقتك، ولا يحاول عواد تحميل تجاوز هذا القيد.";
  if (/unable to download webpage|network is unreachable|timed out/.test(text)) return "تعذّر الوصول إلى الفيديو. تحقق من الاتصال وحاول لاحقًا.";
  if (/yt_dlp|no module named|not found/.test(text)) return "خدمة yt-dlp غير مثبتة على الخادم. راجع تعليمات تشغيل الخادم المرفقة.";
  return "تعذّر تنزيل الفيديو. قد يكون الرابط منتهيًا أو المحتوى غير متاح للتنزيل.";
}

function runYtDlp(args: string[], timeoutMs = 35_000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON, ["-m", "yt_dlp", ...args], { stdio: ["ignore", "pipe", "pipe"], shell: false });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("timeout")); }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); if (stdout.length > 2_000_000) child.kill("SIGTERM"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-30_000); });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr || `yt-dlp exited ${code}`));
    });
  });
}

function findSupportedExtractor(url: URL, timeoutMs = 12_000): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON, [EXTRACTOR_VALIDATOR, url.toString()], { stdio: ["ignore", "pipe", "pipe"], shell: false });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => { stdout = (stdout + chunk.toString()).slice(0, 32_000); });
    child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-10_000); });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) { reject(new Error("yt-dlp extractor check timed out.")); return; }
      if (code === 1) { resolve(null); return; }
      if (code !== 0) { reject(new Error(stderr || `yt-dlp extractor check exited ${code}`)); return; }
      try {
        const result = JSON.parse(stdout) as { extractor_key?: unknown };
        resolve(typeof result.extractor_key === "string" ? result.extractor_key : null);
      } catch {
        reject(new Error("yt-dlp returned an invalid extractor result."));
      }
    });
  });
}

function getQualityOptions(formats: Array<{ height?: number | null; vcodec?: string; acodec?: string }> = []) {
  const heights = [...new Set(formats.filter((f) => f.vcodec !== "none" && f.height).map((f) => Number(f.height)))].sort((a, b) => b - a);
  const choices = [2160, 1440, 1080, 720, 480, 360].filter((height) => heights.some((available) => available >= height));
  return [{ id: "best", label: "أفضل جودة" }, ...choices.map((height) => ({ id: String(height), label: `${height}p` }))];
}

function qualitySelector(value: unknown): string {
  if (value === "best" || value === undefined) return "best";
  if (typeof value === "string" && /^(360|480|720|1080|1440|2160)$/.test(value)) return `best[height<=${value}][ext=mp4]/best[height<=${value}]/best`;
  throw new Error("الجودة المختارة غير صالحة.");
}

function platformLabel(url: URL, extractorKey: string): string {
  const host = url.hostname.toLowerCase();
  if (/tiktok|douyin/.test(host)) return "TikTok";
  if (/youtube|youtu\.be/.test(host)) return "YouTube";
  if (/instagram/.test(host)) return "Instagram";
  if (/facebook|fb\.watch/.test(host)) return "Facebook";
  if (/twitter|x\.com/.test(host)) return "X";
  if (/threads\.net/.test(host)) return "Threads";
  if (/vk\.com|vk\.ru/.test(host)) return "VK";
  const key = extractorKey.replace(/(?:IE|Playlist|Tab)$/i, "");
  const labels: Record<string, string> = {
    youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram", facebook: "Facebook",
    twitter: "X", x: "X", threads: "Threads", vk: "VK", vimeo: "Vimeo", twitch: "Twitch", reddit: "Reddit",
    dailymotion: "Dailymotion", bilibili: "Bilibili", pinterest: "Pinterest",
    snapchat: "Snapchat", linkedin: "LinkedIn", tumblr: "Tumblr",
  };
  return labels[key.toLowerCase()] ?? (key || "منصة أخرى");
}

async function cleanupOldFiles() {
  try {
    const names = await readdir(OUTPUT_DIR);
    await Promise.all(names.map(async (name) => {
      const file = path.join(OUTPUT_DIR, name);
      try { if (Date.now() - (await stat(file)).mtimeMs > JOB_TTL_MS) await unlink(file); } catch { /* concurrent cleanup */ }
    }));
  } catch { /* directory may not exist yet */ }
  for (const [id, job] of jobs) if (Date.now() - job.createdAt > JOB_TTL_MS) jobs.delete(id);
}

export function registerDownloadRoutes(app: Express) {
  app.post("/api/video/info", async (req, res) => {
    if (rateLimited(req, res)) return;
    const url = validUrl(req.body?.url);
    if (!url) return res.status(400).json({ message: "أدخل رابط HTTPS عامًا صالحًا من منصة فيديو." });
    let videoUrl: URL;
    try {
      videoUrl = await resolveFacebookShareUrl(url);
    } catch {
      return res.status(422).json({ message: "تعذّر تحويل رابط المشاركة إلى رابط فيديو مباشر. افتح الفيديو العام في Facebook وانسخ رابط Reel أو Video مباشرة." });
    }
    try {
      const extractorKey = await findSupportedExtractor(videoUrl);
      if (!extractorKey) return res.status(422).json({ message: "هذا الرابط لا يطابق مستخرج فيديو مدعومًا حاليًا. جرّب رابطًا عامًا من TikTok أو YouTube أو منصة يدعمها yt-dlp." });
      const { stdout } = await runYtDlp(["--js-runtimes", "node", "--dump-single-json", "--skip-download", "--no-playlist", "--no-warnings", "--no-cookies", "--no-cookies-from-browser", "--socket-timeout", "12", videoUrl.toString()]);
      const metadata = JSON.parse(stdout) as { title?: string; duration?: number; formats?: Array<{ height?: number | null; vcodec?: string; acodec?: string }>; live_status?: string; extractor_key?: string; extractor?: string };
      if (metadata.live_status === "is_live" || (metadata.duration && metadata.duration > MAX_VIDEO_SECONDS)) {
        return res.status(422).json({ message: "يدعم التطبيق فيديوهات لا تتجاوز 20 دقيقة، ولا ينزّل البث المباشر." });
      }
      const platform = platformLabel(videoUrl, metadata.extractor_key ?? metadata.extractor ?? extractorKey);
      return res.json({ title: metadata.title || "فيديو بدون عنوان", duration: metadata.duration ?? null, platform, qualities: getQualityOptions(metadata.formats) });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      return res.status(422).json({ message: friendlyError(message) });
    }
  });

  app.post("/api/downloads", async (req, res) => {
    if (rateLimited(req, res)) return;
    const url = validUrl(req.body?.url);
    if (!url) return res.status(400).json({ message: "أدخل رابط HTTPS عامًا صالحًا من منصة فيديو." });
    let videoUrl: URL;
    try {
      videoUrl = await resolveFacebookShareUrl(url);
    } catch {
      return res.status(422).json({ message: "تعذّر تحويل رابط المشاركة إلى رابط فيديو مباشر. افتح الفيديو العام في Facebook وانسخ رابط Reel أو Video مباشرة." });
    }
    let extractorKey: string | null;
    try { extractorKey = await findSupportedExtractor(videoUrl); }
    catch { return res.status(503).json({ message: "خدمة التعرّف على المنصة غير متاحة مؤقتًا. حاول لاحقًا." }); }
    if (!extractorKey) return res.status(422).json({ message: "هذا الرابط لا يطابق مستخرج فيديو مدعومًا حاليًا. جرّب رابطًا عامًا من TikTok أو YouTube أو منصة يدعمها yt-dlp." });
    let format: string;
    try { format = qualitySelector(req.body?.quality); }
    catch (error) { return res.status(400).json({ message: error instanceof Error ? error.message : "جودة غير صالحة." }); }
    if ([...jobs.values()].filter((job) => job.state === "queued" || job.state === "downloading").length >= MAX_ACTIVE_JOBS) {
      return res.status(429).json({ message: "الخادم مشغول بتنزيلين حاليًا. انتظر قليلًا ثم حاول مجددًا." });
    }
    await cleanupOldFiles();
    mkdirSync(OUTPUT_DIR, { recursive: true, mode: 0o700 });
    const id = randomUUID();
    const template = path.join(OUTPUT_DIR, `${id}.%(ext)s`);
    const safeTitle = typeof req.body?.title === "string" ? req.body.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").trim().slice(0, 160) : "";
    const job: Job = { id, title: safeTitle || "فيديو جارٍ تنزيله", state: "downloading", progress: 0, createdAt: Date.now() };
    jobs.set(id, job);
    const child = spawn(PYTHON, ["-m", "yt_dlp", "--js-runtimes", "node", "--newline", "--no-playlist", "--no-warnings", "--no-cookies", "--no-cookies-from-browser", "--max-filesize", "250M", "--match-filter", `duration <= ${MAX_VIDEO_SECONDS} & !is_live`, "--progress-template", "download:%(progress._percent_str)s", "--format", format, "--merge-output-format", "mp4", "--output", template, "--print", "after_move:filepath", videoUrl.toString()], { stdio: ["ignore", "pipe", "pipe"], shell: false });
    job.process = child;
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stderr = (stderr + text).slice(-30_000);
      const match = text.match(/(\d{1,3}(?:\.\d+)?)%/);
      if (match) job.progress = Math.max(0, Math.min(99, Number(match[1])));
      const title = text.match(/Destination:\s*(?:[^/\\]*\/)?(.+?)(?:\r?\n|$)/);
      if (title?.[1] && !job.title) job.title = title[1];
    });
    child.on("error", (error) => { job.state = "failed"; job.error = friendlyError(error.message); job.process = undefined; });
    child.on("close", (code) => {
      job.process = undefined;
      if (code !== 0) {
        const safeDiagnostic = stderr.replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted-url]").slice(-2_000);
        console.warn("[download-api] yt_dlp_failed", JSON.stringify({ id, exitCode: code, stderr: safeDiagnostic }));
        job.state = "failed"; job.error = friendlyError(stderr); return;
      }
      const printedPath = stdout.trim().split(/\r?\n/).filter(Boolean).at(-1);
      const outputRoot = path.resolve(OUTPUT_DIR);
      const printedIsValid = !!printedPath &&
        path.resolve(printedPath).startsWith(`${outputRoot}${path.sep}`) &&
        existsSync(printedPath);
      const discoveredPath = printedIsValid ? undefined : (() => {
        try {
          const prefix = `${id}.`;
          const name = readdirSync(OUTPUT_DIR).find((entry) => entry.startsWith(prefix));
          return name ? path.join(OUTPUT_DIR, name) : undefined;
        } catch { return undefined; }
      })();
      const candidate = printedIsValid ? printedPath : discoveredPath;
      if (!candidate || !existsSync(candidate)) {
        console.error("[download-api] output_missing", JSON.stringify({ id, exitCode: code, stdoutLines: stdout.trim().split(/\r?\n/).filter(Boolean).length }));
        job.state = "failed"; job.error = "لم يكتمل إنشاء ملف الفيديو على الخادم. أعد المحاولة برابط Reel عام ومتاح، وإذا تكرر الخطأ أرسل الرابط للدعم."; return;
      }
      try {
        if (statSync(candidate).size > MAX_FILE_BYTES) { void unlink(candidate).catch(() => undefined); job.state = "failed"; job.error = "حجم الفيديو أكبر من الحد المسموح به (250 ميغابايت)."; return; }
      } catch { job.state = "failed"; job.error = "تعذّر التحقق من ملف الفيديو."; return; }

      job.filePath = candidate;
      job.state = "completed";
      job.progress = 100;
    });
    return res.status(202).json({ id, title: "جارٍ تجهيز الفيديو" });
  });

  app.get("/api/downloads/:id", (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ message: "انتهت صلاحية مهمة التنزيل. أعد المحاولة من الرابط." });
    return res.json({ id: job.id, state: job.state, progress: job.progress, title: job.title, error: job.error, ...(job.state === "completed" ? { fileUrl: `/api/downloads/${job.id}/file`, filename: path.basename(job.filePath || "video.mp4") } : {}) });
  });

  app.get("/api/downloads/:id/file", (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || job.state !== "completed" || !job.filePath || !existsSync(job.filePath)) return res.status(404).json({ message: "ملف الفيديو غير موجود أو انتهت صلاحيته." });
    res.type(job.filePath);
    res.setHeader("Cache-Control", "no-store");
    return res.download(job.filePath, path.basename(job.filePath));
  });
}
