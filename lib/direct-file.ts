import { MAX_LOCAL_VIDEO_BYTES, validateVideoHeader } from "./local-media";
import { classifyVideoUrl } from "./share-url";

export const DIRECT_VIDEO_EXTENSIONS = new Set(["mp4", "m4v", "mov", "webm", "mkv", "3gp", "avi", "ts"]);
export const DIRECT_DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000;
export const DIRECT_PREFLIGHT_TIMEOUT_MS = 20 * 1000;

/**
 * Media CDN hosts of social platforms. A raw media URL copied out of a
 * platform player is not an authorized direct file, so it stays blocked even
 * though its host is not the platform's post host.
 */
const BLOCKED_MEDIA_HOST_SUFFIXES = [
  "fbcdn.net",
  "cdninstagram.com",
  "googlevideo.com",
  "ytimg.com",
  "tiktokcdn.com",
  "tiktokcdn-us.com",
  "tiktokv.com",
  "twimg.com",
  "video.twimg.com",
  "snapcdn.app",
  "redd.it",
  "redditmedia.com",
  "vimeocdn.com",
  "twitchcdn.net",
  "bilibili.com",
  "pinimg.com",
];

export type DirectFileInfo = {
  url: string;
  host: string;
  extension: string;
  fileName: string;
  title: string;
};

export type DirectFileClassification =
  | { ok: true; info: DirectFileInfo }
  | { ok: false; reason: string };

function isIpHost(host: string): boolean {
  if (host.includes(":")) return true; // IPv6 literal (URL keeps brackets out of hostname)
  const parts = host.split(".");
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

function isBlockedHost(host: string): boolean {
  if (!host.includes(".")) return true;
  if (isIpHost(host)) return true;
  if (host === "localhost" || /\.(?:localhost|local|internal|lan|home|test|invalid|onion)$/.test(host)) return true;
  return BLOCKED_MEDIA_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

function parseHttpsUrl(raw: string): URL | { error: string } {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return { error: "الرابط غير صالح. الصق رابط HTTPS كاملًا لملف فيديو مباشر." };
  }
  if (parsed.protocol !== "https:") {
    return { error: "يُقبل رابط HTTPS فقط لتنزيل ملف مباشر؛ روابط HTTP مرفوضة." };
  }
  if (parsed.username || parsed.password) {
    return { error: "الرابط يحتوي على بيانات دخول مضمّنة، وهذا مرفوض. لا ترسل اسم مستخدم أو كلمة مرور داخل الرابط." };
  }
  if (parsed.port && parsed.port !== "443") {
    return { error: "الروابط ذات المنفذ غير القياسي مرفوضة لتنزيل ملف مباشر." };
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || isBlockedHost(host)) {
    return { error: "هذا المضيف مرفوض: لا يُنزّل التطبيق من عناوين محلية أو داخلية أو خوادم وسائط المنصات." };
  }
  return parsed;
}

function sanitizeTitle(fileName: string): string {
  let decoded = fileName;
  try { decoded = decodeURIComponent(fileName); } catch { /* keep raw name */ }
  return decoded.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").trim().slice(0, 120) || "فيديو مباشر";
}

/**
 * Decide whether a pasted/shared link is an authorized-style direct video
 * file (as opposed to a platform post, which stays on the official-save
 * path). Pure and local: performs no I/O.
 */
export function classifyDirectFileUrl(raw: string): DirectFileClassification {
  const parsedOrError = parseHttpsUrl(raw);
  if (!(parsedOrError instanceof URL)) return { ok: false, reason: parsedOrError.error };
  const parsed = parsedOrError;

  const platform = classifyVideoUrl(parsed.toString());
  if (!platform) return { ok: false, reason: "الرابط غير صالح أو مضيفه مرفوض." };
  if (platform !== "منصة أخرى") {
    return { ok: false, reason: `هذا رابط ${platform}، وليس ملفًا مباشرًا؛ يبقى على مسار الحفظ الرسمي.` };
  }

  const fileName = parsed.pathname.split("/").filter(Boolean).pop() ?? "";
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (!DIRECT_VIDEO_EXTENSIONS.has(extension)) {
    return { ok: false, reason: "رابط الملف المباشر يجب أن ينتهي بامتداد فيديو معروف مثل mp4 أو mov أو webm." };
  }

  return {
    ok: true,
    info: {
      url: parsed.toString(),
      host: parsed.hostname.toLowerCase(),
      extension,
      fileName,
      title: sanitizeTitle(fileName),
    },
  };
}

export function isDirectFileUrl(raw: string): boolean {
  return classifyDirectFileUrl(raw).ok;
}

/** Validate a redirect target (final URL after following redirects). */
export function validateRedirectTarget(finalUrl: string): void {
  const parsedOrError = parseHttpsUrl(finalUrl);
  if (!(parsedOrError instanceof URL)) {
    throw new Error(`توقف التنزيل: ${parsedOrError.error}`);
  }
  const platform = classifyVideoUrl(parsedOrError.toString());
  if (!platform || platform !== "منصة أخرى") {
    throw new Error("توقف التنزيل: حوّل الرابط إلى منصة أو مضيف مرفوض، فلا يُكمل التطبيق.");
  }
}

const GENERIC_CONTENT_TYPES = new Set(["application/octet-stream", "binary/octet-stream", "application/x-unknown"]);

export function validateDirectContentType(contentType: string | null | undefined): void {
  const mime = (contentType ?? "").toLowerCase().split(";")[0].trim();
  if (!mime) {
    throw new Error("لم يعلن الخادم نوع المحتوى، فرفض التطبيق التنزيل احتياطًا.");
  }
  if (mime.startsWith("video/") || GENERIC_CONTENT_TYPES.has(mime)) return;
  if (mime === "text/html" || mime === "application/xhtml+xml") {
    throw new Error("الرابط يعيد صفحة ويب HTML وليس ملف فيديو. لم يُنزّل شيء.");
  }
  throw new Error(`نوع المحتوى «${mime}» ليس فيديو، فرفض التطبيق التنزيل.`);
}

export function validateDirectContentLength(contentLength: string | null | undefined): number | null {
  if (contentLength === null || contentLength === undefined || contentLength.trim() === "") return null;
  const size = Number(contentLength);
  if (!Number.isFinite(size) || size < 0) return null;
  if (size === 0) throw new Error("الخادم أعلن أن الملف فارغ. لم يُنزّل شيء.");
  if (size > MAX_LOCAL_VIDEO_BYTES) {
    throw new Error("حجم الملف أكبر من الحد المسموح به (250 ميغابايت). لم يبدأ التنزيل.");
  }
  return size;
}

export type DirectPreflight = { finalUrl: string; contentType: string; contentLength: number | null };

type FetchLike = (input: string, init?: Record<string, unknown>) => Promise<{
  status: number;
  url: string;
  headers: { get(name: string): string | null };
  body?: { cancel?: () => Promise<void> } | null;
}>;

/**
 * Preflight a direct file URL before downloading: follow redirects with a
 * HEAD request (falling back to a 1-byte ranged GET), then verify the final
 * URL, the declared content type and the declared size. No cookies and no
 * credentials are sent. This checks where the link lands *now*; the native
 * downloader cannot re-verify every redirect hop during the transfer itself,
 * so the downloaded file is additionally size- and header-checked before it
 * enters the library (see downloadDirectFile).
 */
export async function preflightDirectFile(
  info: DirectFileInfo,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  timeoutMs = DIRECT_PREFLIGHT_TIMEOUT_MS,
): Promise<DirectPreflight> {
  const attempt = async (method: "HEAD" | "GET") => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(info.url, {
        method,
        redirect: "follow",
        credentials: "omit",
        headers: method === "GET"
          ? { Accept: "video/*,application/octet-stream", Range: "bytes=0-0" }
          : { Accept: "video/*,application/octet-stream" },
        signal: controller.signal,
      });
      // We only need the headers; do not pull the body down. HEAD has no
      // body and the ranged GET asks for a single byte, so cancelling the
      // body stream is enough; aborting the controller after the response
      // has resolved can disturb header access in React Native's fetch.
      try { await response.body?.cancel?.(); } catch { /* already closed */ }
      return response;
    } finally {
      clearTimeout(timer);
    }
  };

  let response;
  try {
    response = await attempt("HEAD");
    if (response.status === 405 || response.status === 501) response = await attempt("GET");
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("انتهت مهلة فحص الرابط المباشر. تحقق من الاتصال وحاول مجددًا.");
    }
    throw new Error("تعذّر الوصول إلى رابط الملف المباشر. تحقق من الرابط والاتصال وحاول مجددًا.");
  }

  if (response.status !== 200 && response.status !== 206) {
    throw new Error(`رفض الخادم الطلب (حالة ${response.status}). قد يكون الرابط منتهيًا أو يتطلب تسجيل دخول، والتطبيق لا يسجّل الدخول.`);
  }
  validateRedirectTarget(response.url || info.url);
  const contentType = response.headers.get("content-type");
  validateDirectContentType(contentType);
  const contentLength = validateDirectContentLength(response.headers.get("content-length"));
  return { finalUrl: response.url || info.url, contentType: (contentType ?? "").split(";")[0].trim(), contentLength };
}

export type DirectDownloadTask = {
  downloadAsync(): Promise<{ uri: string; status: number; headers: Record<string, string>; mimeType: string | null } | undefined>;
  cancelAsync(): Promise<void>;
};

export type DirectDownloadFileSystem = {
  documentDirectory: string | null;
  createDownloadResumable(
    url: string,
    fileUri: string,
    options: { headers: Record<string, string> },
    callback: (data: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => void,
  ): DirectDownloadTask;
  getInfoAsync(uri: string): Promise<{ exists: boolean; size?: number }>;
  readAsStringAsync(uri: string, options: { encoding: "utf8"; position: number; length: number }): Promise<string>;
  moveAsync(options: { from: string; to: string }): Promise<void>;
  deleteAsync(uri: string, options: { idempotent: boolean }): Promise<void>;
};

export type DirectDownloadProgress = { written: number; expected: number; ratio: number | null };

export type DirectDownloadHandle = {
  promise: Promise<{ id: string; uri: string; extension: string; size: number }>;
  cancel: () => Promise<void>;
};

/**
 * Download an authorized direct file on-device (no intermediary server).
 * Enforces the size cap during transfer via progress events, an overall
 * timeout, and post-download status/content-type/size/header checks before
 * the file is moved into the app library.
 */
export function downloadDirectFile(
  info: DirectFileInfo,
  fileSystem: DirectDownloadFileSystem,
  options: {
    id?: string;
    timeoutMs?: number;
    onProgress?: (progress: DirectDownloadProgress) => void;
    fetchImpl?: FetchLike;
    preflight?: boolean;
  } = {},
): DirectDownloadHandle {
  const id = options.id ?? `direct-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  const timeoutMs = options.timeoutMs ?? DIRECT_DOWNLOAD_TIMEOUT_MS;
  let task: DirectDownloadTask | null = null;
  let cancelled = false;
  let failure: Error | null = null;

  const cancel = async () => {
    cancelled = true;
    try { await task?.cancelAsync(); } catch { /* already finished */ }
  };

  const promise = (async () => {
    const directory = fileSystem.documentDirectory;
    if (!directory) throw new Error("تعذّر الوصول إلى مساحة التطبيق الداخلية.");
    if (options.preflight !== false) {
      await preflightDirectFile(info, options.fetchImpl);
    }
    if (cancelled) throw new Error("تم إلغاء التنزيل.");

    const temporaryUri = `${directory}awad-${id}.partial`;
    const uri = `${directory}awad-${id}.${info.extension}`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      task = fileSystem.createDownloadResumable(
        info.url,
        temporaryUri,
        { headers: { Accept: "video/*,application/octet-stream" } },
        ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
          if (totalBytesExpectedToWrite > MAX_LOCAL_VIDEO_BYTES || totalBytesWritten > MAX_LOCAL_VIDEO_BYTES) {
            failure = new Error("حجم الملف أكبر من الحد المسموح به (250 ميغابايت). أُوقف التنزيل وحُذف الجزء المنزّل.");
            void cancel();
            return;
          }
          options.onProgress?.({
            written: totalBytesWritten,
            expected: totalBytesExpectedToWrite,
            ratio: totalBytesExpectedToWrite > 0 ? Math.min(1, totalBytesWritten / totalBytesExpectedToWrite) : null,
          });
        },
      );
      timer = setTimeout(() => {
        failure = new Error("تجاوز التنزيل المهلة المحددة (15 دقيقة). أُوقف وحُذف الجزء المنزّل؛ حاول مجددًا باتصال أسرع.");
        void cancel();
      }, timeoutMs);

      const result = await task.downloadAsync();
      if (!result) {
        throw failure ?? new Error("تم إلغاء التنزيل؛ لم يُحفظ شيء في السجل.");
      }
      if (failure) throw failure;
      if (result.status !== 200 && result.status !== 206) {
        throw new Error(`رفض الخادم التنزيل (حالة ${result.status}). لم يُحفظ شيء في السجل.`);
      }
      const headerType = result.headers["content-type"] ?? result.headers["Content-Type"] ?? result.mimeType;
      validateDirectContentType(headerType);

      const downloaded = await fileSystem.getInfoAsync(temporaryUri);
      if (!downloaded.exists || !downloaded.size || downloaded.size <= 0) {
        throw new Error("لم يكتمل تنزيل الملف على الجهاز. لم يُضف إلى السجل.");
      }
      if (downloaded.size > MAX_LOCAL_VIDEO_BYTES) {
        throw new Error("حجم الملف أكبر من الحد المسموح به (250 ميغابايت). حُذف الملف المنزّل.");
      }
      const prefix = await fileSystem.readAsStringAsync(temporaryUri, { encoding: "utf8", position: 0, length: 512 });
      validateVideoHeader(prefix);
      await fileSystem.moveAsync({ from: temporaryUri, to: uri });
      return { id, uri, extension: info.extension, size: downloaded.size };
    } catch (error) {
      await Promise.all([
        fileSystem.deleteAsync(temporaryUri, { idempotent: true }).catch(() => undefined),
        fileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined),
      ]);
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }
  })();

  return { promise, cancel };
}
