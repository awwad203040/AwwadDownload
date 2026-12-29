import { YtdlpDownloader, type NativeDownloadResult, type NativeUpdateResult } from "../modules/ytdlp-downloader";
import {
  checkContentSafety,
  ContentSafetyBlockedError,
  INAPPROPRIATE_CONTENT_MESSAGE,
} from "../shared/content-safety";
import {
  evaluateVideoPolicy,
  VideoPolicyBlockedError,
  type VideoCategoryKey,
  type VideoDownloadPolicy,
} from "../shared/video-policy";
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
  uploaderUrl?: string;
  platform: VideoPlatform;
  resolvedUrl: string;
  qualities: QualityOption[];
  fastPreview?: boolean;
};

const INSPECT_CACHE_TTL_MS = 15 * 60 * 1000;
const INSPECT_CACHE_MAX = 60;
const inspectCache = new Map<string, { expiresAt: number; video?: InspectedVideo; blocked?: boolean; reason?: string }>();

export function clearInspectCache(): void {
  inspectCache.clear();
}

function getCachedInspection(key: string): { video?: InspectedVideo; blocked?: boolean; reason?: string } | null {
  const entry = inspectCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    inspectCache.delete(key);
    return null;
  }
  return entry;
}

function setCachedInspection(key: string, video: InspectedVideo): void {
  if (inspectCache.size >= INSPECT_CACHE_MAX) {
    const oldest = inspectCache.keys().next().value;
    if (oldest) inspectCache.delete(oldest);
  }
  inspectCache.set(key, { expiresAt: Date.now() + INSPECT_CACHE_TTL_MS, video });
}

function setCachedBlocked(key: string, reason = INAPPROPRIATE_CONTENT_MESSAGE): void {
  if (inspectCache.size >= INSPECT_CACHE_MAX) {
    const oldest = inspectCache.keys().next().value;
    if (oldest) inspectCache.delete(oldest);
  }
  inspectCache.set(key, { expiresAt: Date.now() + INSPECT_CACHE_TTL_MS, blocked: true, reason });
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

type FastPreviewPayload = Partial<InspectedVideo> & {
  heights?: number[];
  description?: string;
  blocked?: boolean;
  blockReason?: string;
  policyBlocked?: boolean;
  policyReason?: string;
  matchedCategory?: VideoCategoryKey;
  matchedCategoryLabel?: string;
  possiblySensitive?: boolean | null;
  ageRestricted?: boolean | null;
  isFamilyFriendly?: boolean | null;
};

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
): Promise<FastPreviewPayload | null> {
  if (platform === "YouTube") {
    const data = await fetchJsonWithTimeout<{
      title?: string;
      author_name?: string;
      author_url?: string;
      thumbnail_url?: string;
    }>(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, 3200);
    if (!data?.title) return null;
    return {
      title: data.title,
      uploader: data.author_name || "",
      uploaderUrl: data.author_url || undefined,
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
        nsfw?: boolean;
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
      uploaderUrl: d.author?.unique_id ? `https://www.tiktok.com/@${d.author.unique_id}` : undefined,
      platform: "TikTok",
      resolvedUrl: url,
      heights: d.hdplay ? [1080, 720, 480] : [720, 480, 360],
      ageRestricted: d.nsfw === true ? true : null,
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
          possibly_sensitive?: boolean;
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
      const screenName = tweet.author?.screen_name || handle;
      return {
        title: (tweet.text || "فيديو X").replace(/https?:\/\/t\.co\/\S+/g, "").trim() || "فيديو X",
        duration: typeof video?.duration === "number" && video.duration > 0 ? video.duration : null,
        thumbnail: video?.thumbnail_url || "",
        uploader: tweet.author?.name || tweet.author?.screen_name || "",
        uploaderUrl: screenName ? `https://x.com/${screenName}` : undefined,
        platform: "X",
        resolvedUrl: url,
        heights: typeof video?.height === "number" && video.height > 0 ? [video.height] : [],
        possiblySensitive: tweet.possibly_sensitive === true ? true : null,
      };
    } catch {
      return null;
    }
  }

  return null;
}

async function fetchFastPreviewViaCloud(url: string): Promise<FastPreviewPayload | null> {
  const apiUrl = `${LIVE_CONTROL_API_BASE_URL}/api/inspect?url=${encodeURIComponent(url)}`;
  const data = await fetchJsonWithTimeout<{
    ok?: boolean;
    blocked?: boolean;
    blockReason?: string;
    policyBlocked?: boolean;
    policyReason?: string;
    matchedCategory?: VideoCategoryKey;
    matchedCategoryLabel?: string;
    title?: string;
    description?: string;
    duration?: number | null;
    thumbnail?: string;
    uploader?: string;
    uploaderUrl?: string;
    platform?: string;
    resolvedUrl?: string;
    heights?: number[];
    possiblySensitive?: boolean | null;
    ageRestricted?: boolean | null;
    isFamilyFriendly?: boolean | null;
  }>(apiUrl, 4500);
  if (!data) return null;
  if (data.blocked) {
    return {
      blocked: true,
      blockReason: data.blockReason || INAPPROPRIATE_CONTENT_MESSAGE,
      resolvedUrl: data.resolvedUrl || url,
    };
  }
  if (data.policyBlocked) {
    return {
      policyBlocked: true,
      policyReason: data.policyReason,
      matchedCategory: data.matchedCategory,
      matchedCategoryLabel: data.matchedCategoryLabel,
      resolvedUrl: data.resolvedUrl || url,
    };
  }
  if (!data.ok) return null;
  return {
    title: data.title,
    description: data.description,
    duration: typeof data.duration === "number" && data.duration > 0 ? data.duration : null,
    thumbnail: data.thumbnail || "",
    uploader: data.uploader || "",
    uploaderUrl: data.uploaderUrl,
    resolvedUrl: data.resolvedUrl || url,
    heights: Array.isArray(data.heights) ? data.heights : [],
    possiblySensitive: data.possiblySensitive ?? null,
    ageRestricted: data.ageRestricted ?? null,
    isFamilyFriendly: data.isFamilyFriendly ?? null,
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
 * oEmbed/JSON APIs against Google Cloud Run `/api/inspect`, screens URL and
 * metadata for sexually explicit / nudity / child-unsafe content, enforces
 * the admin's video-type policy, and never stalls on Python/yt-dlp cold start.
 */
export async function inspectSocialVideoFast(
  rawUrl: string,
  videoPolicy?: VideoDownloadPolicy,
): Promise<InspectedVideo> {
  const url = rawUrl.trim();
  const initialPlatform = classifyVideoUrl(url);
  if (!initialPlatform) {
    throw new Error("أدخل رابط HTTPS صالحًا من منصة فيديو.");
  }

  // 0ms safety check on the raw URL & adult domains before any network request
  const urlSafety = checkContentSafety({ url });
  if (urlSafety.blocked) {
    setCachedBlocked(url, urlSafety.reason);
    throw new ContentSafetyBlockedError(urlSafety.reason, urlSafety.category);
  }

  if (videoPolicy) {
    const urlPolicy = evaluateVideoPolicy({ url, stage: "url_only" }, videoPolicy);
    if (!urlPolicy.allowed) {
      throw new VideoPolicyBlockedError(urlPolicy.reason, urlPolicy);
    }
  }

  const cached = getCachedInspection(url);
  if (cached?.blocked) {
    throw new ContentSafetyBlockedError(cached.reason || INAPPROPRIATE_CONTENT_MESSAGE);
  }
  if (cached?.video) {
    if (videoPolicy) {
      const cachedPolicy = evaluateVideoPolicy(
        {
          url,
          resolvedUrl: cached.video.resolvedUrl,
          uploaderUrl: cached.video.uploaderUrl,
          title: cached.video.title,
          uploader: cached.video.uploader,
          duration: cached.video.duration,
          stage: "full",
        },
        videoPolicy,
      );
      if (!cachedPolicy.allowed) {
        throw new VideoPolicyBlockedError(cachedPolicy.reason, cachedPolicy);
      }
    }
    return cached.video;
  }

  const racers: Array<Promise<FastPreviewPayload | null>> = [
    fetchFastPreviewViaCloud(url),
  ];
  if (initialPlatform === "YouTube" || initialPlatform === "TikTok" || initialPlatform === "X") {
    racers.unshift(fetchFastPreviewDirect(url, initialPlatform));
  }

  const fast = await firstNonNull(racers);
  if (fast?.blocked) {
    const reason = fast.blockReason || INAPPROPRIATE_CONTENT_MESSAGE;
    setCachedBlocked(url, reason);
    throw new ContentSafetyBlockedError(reason, "age_restricted");
  }
  if (fast?.policyBlocked) {
    throw new VideoPolicyBlockedError(fast.policyReason, {
      matchedCategory: fast.matchedCategory,
      matchedCategoryLabel: fast.matchedCategoryLabel,
    });
  }

  const resolvedUrl = fast?.resolvedUrl || url;
  const safety = checkContentSafety({
    url,
    resolvedUrl,
    title: fast?.title,
    description: fast?.description,
    uploader: fast?.uploader,
    isFamilyFriendly: fast?.isFamilyFriendly,
    possiblySensitive: fast?.possiblySensitive,
    ageRestricted: fast?.ageRestricted,
  });
  if (safety.blocked) {
    setCachedBlocked(url, safety.reason);
    if (resolvedUrl !== url) setCachedBlocked(resolvedUrl, safety.reason);
    throw new ContentSafetyBlockedError(safety.reason, safety.category);
  }

  if (videoPolicy) {
    const metaPolicy = evaluateVideoPolicy(
      {
        url,
        resolvedUrl,
        uploaderUrl: fast?.uploaderUrl,
        title: fast?.title,
        description: fast?.description,
        uploader: fast?.uploader,
        duration: typeof fast?.duration === "number" && fast.duration > 0 ? fast.duration : null,
        stage: fast?.title || fast?.description || fast?.uploader || fast?.uploaderUrl ? "full" : "url_only",
      },
      videoPolicy,
    );
    if (!metaPolicy.allowed) {
      throw new VideoPolicyBlockedError(metaPolicy.reason, metaPolicy);
    }
  }

  const resolvedPlatform = classifyVideoUrl(resolvedUrl) ?? initialPlatform;

  const video: InspectedVideo = {
    title: sanitizeTitle(fast?.title || `فيديو من ${resolvedPlatform}`),
    duration: typeof fast?.duration === "number" && fast.duration > 0 ? fast.duration : null,
    thumbnail: fast?.thumbnail || "",
    uploader: fast?.uploader || "",
    uploaderUrl: fast?.uploaderUrl,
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

export async function inspectSocialVideo(
  rawUrl: string,
  videoPolicy?: VideoDownloadPolicy,
): Promise<InspectedVideo> {
  if (!YtdlpDownloader) {
    throw new Error("محرك التحميل المحلي متاح داخل تطبيق Android المثبت (APK) فقط.");
  }
  const url = rawUrl.trim();
  const initialPlatform = classifyVideoUrl(url);
  if (!initialPlatform) {
    throw new Error("أدخل رابط HTTPS صالحًا من منصة فيديو.");
  }

  const urlSafety = checkContentSafety({ url });
  if (urlSafety.blocked) {
    setCachedBlocked(url, urlSafety.reason);
    throw new ContentSafetyBlockedError(urlSafety.reason, urlSafety.category);
  }

  if (videoPolicy) {
    const urlPolicy = evaluateVideoPolicy({ url, stage: "url_only" }, videoPolicy);
    if (!urlPolicy.allowed) {
      throw new VideoPolicyBlockedError(urlPolicy.reason, urlPolicy);
    }
  }

  const result = await YtdlpDownloader.inspectVideo(url);
  const resolvedPlatform = classifyVideoUrl(result.resolvedUrl) ?? initialPlatform;
  const safety = checkContentSafety({
    url,
    resolvedUrl: result.resolvedUrl,
    title: result.title,
    uploader: result.uploader,
  });
  if (safety.blocked) {
    setCachedBlocked(url, safety.reason);
    if (result.resolvedUrl && result.resolvedUrl !== url) setCachedBlocked(result.resolvedUrl, safety.reason);
    throw new ContentSafetyBlockedError(safety.reason, safety.category);
  }

  if (videoPolicy) {
    const metaPolicy = evaluateVideoPolicy(
      {
        url,
        resolvedUrl: result.resolvedUrl,
        title: result.title,
        uploader: result.uploader,
        duration: Number.isFinite(result.duration) && result.duration > 0 ? result.duration : null,
        stage: "full",
      },
      videoPolicy,
    );
    if (!metaPolicy.allowed) {
      throw new VideoPolicyBlockedError(metaPolicy.reason, metaPolicy);
    }
  }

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
