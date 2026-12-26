import { YtdlpDownloader, type NativeDownloadResult, type NativeUpdateResult } from "../modules/ytdlp-downloader";
import { classifyVideoUrl, type VideoPlatform } from "./share-url";

const LIVE_CONTROL_API_BASE_URL =
  "https://awwad-download-api-546679920648.europe-west2.run.app";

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
  fastPreview?: boolean;
};

const INSPECT_CACHE_TTL_MS = 15 * 60 * 1000;
const INSPECT_CACHE_MAX = 60;
const inspectCache = new Map<string, { expiresAt: number; video: InspectedVideo }>();

export function clearInspectCache(): void {
  inspectCache.clear();
}

function getCachedInspection(key: string): InspectedVideo | null {
  const entry = inspectCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    inspectCache.delete(key);
    return null;
  }
  return entry.video;
}

function setCachedInspection(key: string, video: InspectedVideo): void {
  if (inspectCache.size >= INSPECT_CACHE_MAX) {
    const oldest = inspectCache.keys().next().value;
    if (oldest) inspectCache.delete(oldest);
  }
  inspectCache.set(key, { expiresAt: Date.now() + INSPECT_CACHE_TTL_MS, video });
}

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

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFastPreviewDirect(
  url: string,
  platform: VideoPlatform,
): Promise<Partial<InspectedVideo> & { heights?: number[] } | null> {
  if (platform === "YouTube") {
    const data = await fetchJsonWithTimeout<{
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    }>(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, 3200);
    if (!data?.title) return null;
    return {
      title: data.title,
      uploader: data.author_name || "",
      thumbnail: data.thumbnail_url || "",
      platform: "YouTube",
      resolvedUrl: url,
    };
  }

  if (platform === "TikTok") {
    const json = await fetchJsonWithTimeout<{
      code?: number;
      data?: {
        title?: string;
        duration?: number;
        cover?: string;
        origin_cover?: string;
        hdplay?: string;
        author?: { nickname?: string; unique_id?: string };
      };
    }>(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`, 3500);
    const d = json?.data;
    if (json?.code !== 0 || !d) return null;
    return {
      title: d.title || "فيديو TikTok",
      duration: typeof d.duration === "number" && d.duration > 0 ? d.duration : null,
      thumbnail: d.cover || d.origin_cover || "",
      uploader: d.author?.nickname || d.author?.unique_id || "",
      platform: "TikTok",
      resolvedUrl: url,
      heights: d.hdplay ? [1080, 720, 480] : [720, 480, 360],
    };
  }

  if (platform === "X") {
    try {
      const parsed = new URL(url);
      const match = parsed.pathname.match(/\/([^/]+)\/status\/(\d+)/i);
      if (!match) return null;
      const [, handle, id] = match;
      const json = await fetchJsonWithTimeout<{
        tweet?: {
          text?: string;
          author?: { name?: string; screen_name?: string };
          media?: {
            videos?: Array<{ thumbnail_url?: string; duration?: number; height?: number }>;
            all?: Array<{ thumbnail_url?: string; duration?: number; height?: number }>;
          };
        };
      }>(`https://api.fxtwitter.com/${handle}/status/${id}`, 3200);
      const tweet = json?.tweet;
      if (!tweet) return null;
      const video = tweet.media?.videos?.[0] ?? tweet.media?.all?.[0];
      return {
        title: (tweet.text || "فيديو X").replace(/https?:\/\/t\.co\/\S+/g, "").trim() || "فيديو X",
        duration: typeof video?.duration === "number" && video.duration > 0 ? video.duration : null,
        thumbnail: video?.thumbnail_url || "",
        uploader: tweet.author?.name || tweet.author?.screen_name || "",
        platform: "X",
        resolvedUrl: url,
        heights: typeof video?.height === "number" && video.height > 0 ? [video.height] : [],
      };
    } catch {
      return null;
    }
  }

  return null;
}

async function fetchFastPreviewViaCloud(
  url: string,
): Promise<Partial<InspectedVideo> & { heights?: number[] } | null> {
  const apiUrl = `${LIVE_CONTROL_API_BASE_URL}/api/inspect?url=${encodeURIComponent(url)}`;
  const data = await fetchJsonWithTimeout<{
    ok?: boolean;
    title?: string;
    duration?: number | null;
    thumbnail?: string;
    uploader?: string;
    platform?: string;
    resolvedUrl?: string;
    heights?: number[];
  }>(apiUrl, 4500);
  if (!data?.ok) return null;
  return {
    title: data.title,
    duration: typeof data.duration === "number" && data.duration > 0 ? data.duration : null,
    thumbnail: data.thumbnail || "",
    uploader: data.uploader || "",
    resolvedUrl: data.resolvedUrl || url,
    heights: Array.isArray(data.heights) ? data.heights : [],
  };
}

function firstNonNull<T>(promises: Array<Promise<T | null>>): Promise<T | null> {
  return new Promise((resolve) => {
    if (promises.length === 0) {
      resolve(null);
      return;
    }
    let settled = false;
    let remaining = promises.length;
    for (const p of promises) {
      p.then((value) => {
        if (settled) return;
        if (value !== null) {
          settled = true;
          resolve(value);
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

/**
 * Ultra-fast preview inspection (< 1s typical) that races direct platform
 * oEmbed/JSON APIs against Google Cloud Run `/api/inspect` and never stalls
 * on Python/yt-dlp cold start. Returns a ready-to-download card with all
 * standard qualities even if metadata scraping is blocked.
 */
export async function inspectSocialVideoFast(rawUrl: string): Promise<InspectedVideo> {
  const url = rawUrl.trim();
  const initialPlatform = classifyVideoUrl(url);
  if (!initialPlatform) {
    throw new Error("أدخل رابط HTTPS صالحًا من منصة فيديو.");
  }

  const cached = getCachedInspection(url);
  if (cached) return cached;

  const racers: Array<Promise<Partial<InspectedVideo> & { heights?: number[] } | null>> = [
    fetchFastPreviewViaCloud(url),
  ];
  if (initialPlatform === "YouTube" || initialPlatform === "TikTok" || initialPlatform === "X") {
    racers.unshift(fetchFastPreviewDirect(url, initialPlatform));
  }

  const fast = await firstNonNull(racers);
  const resolvedUrl = fast?.resolvedUrl || url;
  const resolvedPlatform = classifyVideoUrl(resolvedUrl) ?? initialPlatform;

  const video: InspectedVideo = {
    title: sanitizeTitle(fast?.title || `فيديو من ${resolvedPlatform}`),
    duration: typeof fast?.duration === "number" && fast.duration > 0 ? fast.duration : null,
    thumbnail: fast?.thumbnail || "",
    uploader: fast?.uploader || "",
    platform: resolvedPlatform,
    resolvedUrl,
    qualities: buildQualityOptions(Array.isArray(fast?.heights) ? fast.heights : []),
    fastPreview: true,
  };

  if (fast) {
    setCachedInspection(url, video);
    if (resolvedUrl !== url) setCachedInspection(resolvedUrl, video);
  }
  return video;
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

  const video: InspectedVideo = {
    title: sanitizeTitle(result.title || "فيديو"),
    duration: Number.isFinite(result.duration) && result.duration > 0 ? result.duration : null,
    thumbnail: result.thumbnail || "",
    uploader: result.uploader || "",
    platform: resolvedPlatform,
    resolvedUrl: result.resolvedUrl || url,
    qualities: buildQualityOptions(Array.isArray(result.heights) ? result.heights : []),
    fastPreview: false,
  };
  setCachedInspection(url, video);
  if (video.resolvedUrl !== url) setCachedInspection(video.resolvedUrl, video);
  return video;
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
