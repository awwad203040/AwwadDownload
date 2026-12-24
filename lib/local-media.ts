export const MAX_LOCAL_VIDEO_BYTES = 250 * 1024 * 1024;

const VIDEO_EXTENSIONS = new Set(["mp4", "m4v", "mov", "webm", "mkv", "3gp", "avi", "ts"]);
const MIME_EXTENSIONS: Record<string, string> = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "video/x-matroska": "mkv",
  "video/3gpp": "3gp",
};

const EXTENSION_MIME_TYPES: Record<string, string> = {
  mp4: "video/mp4", m4v: "video/x-m4v", mov: "video/quicktime", webm: "video/webm",
  mkv: "video/x-matroska", "3gp": "video/3gpp", avi: "video/x-msvideo", ts: "video/mp2t",
  mp3: "audio/mpeg", m4a: "audio/mp4",
};

export function getVideoMimeType(uri: string): string {
  const extension = uri.split("?")[0].split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIME_TYPES[extension] ?? "video/mp4";
}

export type PickedMedia = { name: string; mimeType?: string | null; size?: number | null };

export function validateVideoHeader(prefix: string): void {
  const text = prefix.replace(/^\uFEFF/, "").trimStart();
  if (/^(?:<!doctype\s+html|<html\b|<head\b|<body\b|<script\b|<title\b)/i.test(text) ||
      /^(?:access denied|forbidden|not found|unauthorized|login required|error(?:\s|:))/i.test(text) ||
      /^\{\s*["']?(?:error|message|status)["']?\s*:/i.test(text)) {
    throw new Error("الملف صفحة HTML أو رسالة خطأ، وليس فيديو صالحًا. لم يُحفظ في السجل.");
  }
}

export function validatePickedVideo(asset: PickedMedia): string {
  const mime = (asset.mimeType ?? "").toLowerCase().split(";")[0].trim();
  if (mime === "text/html" || mime === "application/xhtml+xml") {
    throw new Error("الملف المختار صفحة ويب وليس فيديو. اختر ملف فيديو محفوظًا على جهازك.");
  }

  const genericMimeTypes = new Set(["", "application/octet-stream", "binary/octet-stream", "application/x-unknown"]);
  if (mime && !mime.startsWith("video/") && !genericMimeTypes.has(mime)) {
    throw new Error("نوع الملف غير مدعوم. اختر ملف فيديو محليًا مثل MP4 أو MOV.");
  }

  const rawExtension = asset.name.split(".").pop()?.toLowerCase() ?? "";
  const extension = VIDEO_EXTENSIONS.has(rawExtension) ? rawExtension : MIME_EXTENSIONS[mime];
  if (!extension) {
    throw new Error("نوع الملف غير مدعوم. اختر ملف فيديو محليًا مثل MP4 أو MOV.");
  }
  if (asset.size !== undefined && asset.size !== null) {
    if (!Number.isFinite(asset.size) || asset.size <= 0) throw new Error("ملف الفيديو فارغ أو تعذّر التحقق من حجمه.");
    if (asset.size > MAX_LOCAL_VIDEO_BYTES) throw new Error("حجم الفيديو أكبر من الحد المسموح به (250 ميغابايت).");
  }
  return extension;
}
