import { YtdlpDownloader, type NativeDownloadResult, type NativeUpdateResult } from "../modules/ytdlp-downloader";
import { classifyVideoUrl, type VideoPlatform } from "./share-url";

export type QualityId = "best" | "2160" | "1440" | "1080" | "720" | "480" | "360" | "audio-mp3" | "audio-m4a";

export type QualityOption = {
  id: QualityId;
  label: string;
  isAudio?: boolean;
};

export type InspectedVideo = {
  title: string;
  duration: number | null;
  thumbnail: string;
  uploader: string;
  platform: VideoPlatform;
  resolvedUrl: string;
  qualities: QualityOption[];
};

const STANDARD_HEIGHTS = [2160, 1440, 1080, 720, 480, 360] as const;

export function buildQualityOptions(heights: number[]): QualityOption[] {
  const valid = heights.filter((h) => Number.isFinite(h) && h > 0);
  const availableHeights = valid.length > 0
    ? STANDARD_HEIGHTS.filter((target) => valid.some((actual) => actual >= target))
    : ([1080, 720, 480, 360] as const);

  return [
    { id: "best", label: "أفضل جودة" },
    ...availableHeights.map((h) => ({ id: String(h) as QualityId, label: `${h}p` })),
    { id: "audio-mp3", label: "صوت MP3", isAudio: true },
    { id: "audio-m4a", label: "صوت M4A", isAudio: true },
  ];
}

export function qualityDisplayLabel(quality: QualityId): string {
  switch (quality) {
    case "best": return "أفضل جودة";
    case "audio-mp3": return "صوت MP3";
    case "audio-m4a": return "صوت M4A";
    default: return `${quality}p`;
  }
}

export function isAudioQuality(quality: QualityId): boolean {
  return quality === "audio-mp3" || quality === "audio-m4a";
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return "";
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}

export function sanitizeTitle(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120) || "فيديو";
}

export function isOnDeviceDownloaderAvailable(): boolean {
  return YtdlpDownloader !== null && YtdlpDownloader !== undefined;
}

export async function inspectSocialVideo(rawUrl: string): Promise<InspectedVideo> {
  if (!YtdlpDownloader) {
    throw new Error("محرك التحميل المحلي متاح داخل تطبيق Android المثبت (APK) فقط.");
  }
  const url = rawUrl.trim();
  const initialPlatform = classifyVideoUrl(url);
  if (!initialPlatform) {
    throw new Error("أدخل رابط HTTPS صالحًا من منصة فيديو.");
  }

  const result = await YtdlpDownloader.inspectVideo(url);
  const resolvedPlatform = classifyVideoUrl(result.resolvedUrl) ?? initialPlatform;

  return {
    title: sanitizeTitle(result.title || "فيديو"),
    duration: Number.isFinite(result.duration) && result.duration > 0 ? result.duration : null,
    thumbnail: result.thumbnail || "",
    uploader: result.uploader || "",
    platform: resolvedPlatform,
    resolvedUrl: result.resolvedUrl || url,
    qualities: buildQualityOptions(Array.isArray(result.heights) ? result.heights : []),
  };
}

export async function downloadSocialVideo(params: {
  url: string;
  quality: QualityId;
  outputDir: string;
  processId: string;
  onProgress?: (progress: number, etaSeconds: number, line: string) => void;
}): Promise<NativeDownloadResult & { isAudio: boolean }> {
  if (!YtdlpDownloader) {
    throw new Error("محرك التحميل المحلي متاح داخل تطبيق Android المثبت (APK) فقط.");
  }

  const subscription = YtdlpDownloader.addListener?.("onDownloadProgress", (event) => {
    if (event.processId !== params.processId) return;
    const clamped = Number.isFinite(event.progress) ? Math.max(0, Math.min(100, event.progress)) : 0;
    params.onProgress?.(clamped, event.etaSeconds ?? 0, event.line ?? "");
  });

  try {
    const res = await YtdlpDownloader.downloadVideo(
      params.url,
      params.quality,
      params.outputDir,
      params.processId,
    );
    return {
      ...res,
      isAudio: isAudioQuality(params.quality) || res.extension === "mp3" || res.extension === "m4a",
    };
  } finally {
    subscription?.remove();
  }
}

export async function cancelSocialDownload(processId: string): Promise<boolean> {
  if (!YtdlpDownloader) return false;
  return YtdlpDownloader.cancelDownload(processId);
}

export async function updateDownloaderEngine(channel: "stable" | "nightly" = "nightly"): Promise<NativeUpdateResult> {
  if (!YtdlpDownloader) {
    throw new Error("تحديث المحرك متاح داخل تطبيق Android المثبت فقط.");
  }
  return YtdlpDownloader.updateEngine(channel);
}

export async function getDownloaderEngineVersion(): Promise<string> {
  if (!YtdlpDownloader) return "";
  try {
    return await YtdlpDownloader.getEngineVersion();
  } catch {
    return "";
  }
}

export async function getConnectedSocialPlatforms(): Promise<Partial<Record<"instagram" | "youtube" | "tiktok" | "facebook" | "x", boolean>>> {
  if (!YtdlpDownloader?.getConnectedPlatforms) return {};
  try {
    return await YtdlpDownloader.getConnectedPlatforms();
  } catch {
    return {};
  }
}

export async function authorizeSocialPlatform(
  platform: "instagram" | "youtube" | "tiktok" | "facebook" | "x",
): Promise<Partial<Record<"instagram" | "youtube" | "tiktok" | "facebook" | "x", boolean>>> {
  if (!YtdlpDownloader?.openPlatformLogin) {
    throw new Error("تسجيل الدخول للمنصات متاح داخل تطبيق Android المثبت (APK).");
  }
  return YtdlpDownloader.openPlatformLogin(platform);
}

export async function disconnectSocialPlatform(
  platform: "instagram" | "youtube" | "tiktok" | "facebook" | "x",
): Promise<Partial<Record<"instagram" | "youtube" | "tiktok" | "facebook" | "x", boolean>>> {
  if (!YtdlpDownloader?.disconnectPlatform) return {};
  return YtdlpDownloader.disconnectPlatform(platform);
}

export function platformToAuthKey(
  platform: VideoPlatform | null | undefined,
): "instagram" | "youtube" | "tiktok" | "facebook" | "x" | null {
  switch (platform) {
    case "Instagram": return "instagram";
    case "YouTube": return "youtube";
    case "TikTok": return "tiktok";
    case "Facebook": return "facebook";
    case "X": return "x";
    default: return null;
  }
}

export async function readDeviceClipboard(): Promise<string> {
  if (YtdlpDownloader) {
    try {
      return (await YtdlpDownloader.getClipboardText()) || "";
    } catch {
      return "";
    }
  }
  if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
    try {
      return (await navigator.clipboard.readText()) || "";
    } catch {
      return "";
    }
  }
  return "";
}
