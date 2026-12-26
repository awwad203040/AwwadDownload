import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import {
  DEFAULT_APP_CONTROL_CONFIG,
  normalizeAppControlConfig,
  type AppControlConfig,
} from "@/shared/app-control";

/**
 * Live persistent backend hosted on Google Cloud Run + Firestore.
 * Kept separate from EXPO_PUBLIC_API_BASE_URL so existing installed Users APKs
 * preserve their expo-updates runtimeVersion fingerprint and receive this switch
 * automatically via OTA without requiring a reinstall.
 */
export const LIVE_CONTROL_API_BASE_URL =
  "https://awwad-download-api-546679920648.europe-west2.run.app";

export function getControlApiBaseUrl(): string {
  const override = process.env.EXPO_PUBLIC_CONTROL_API_URL?.trim();
  return (override || LIVE_CONTROL_API_BASE_URL).replace(/\/+$/, "");
}

const CONTROL_STORAGE_KEY = "awadload.control-config.v1";
const ADMIN_PIN_STORAGE_KEY = "awadload.admin-pin.v1";
const ADMIN_TOKEN_STORAGE_KEY = "awadload.admin-token.v1";
export const DEFAULT_ADMIN_PIN = "203040";

export type RemoteSyncStatus = "unknown" | "online" | "offline";

type Listener = (config: AppControlConfig) => void;
type SyncStatusListener = (status: RemoteSyncStatus) => void;
const listeners = new Set<Listener>();
const syncListeners = new Set<SyncStatusListener>();
let currentConfig: AppControlConfig = DEFAULT_APP_CONTROL_CONFIG;
let currentSyncStatus: RemoteSyncStatus = "unknown";

function notify(next: AppControlConfig) {
  currentConfig = next;
  listeners.forEach((fn) => {
    try {
      fn(next);
    } catch {
      // Ignore subscriber errors
    }
  });
}

function notifySyncStatus(status: RemoteSyncStatus) {
  currentSyncStatus = status;
  syncListeners.forEach((fn) => {
    try {
      fn(status);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function subscribeRemoteSyncStatus(listener: SyncStatusListener): () => void {
  syncListeners.add(listener);
  listener(currentSyncStatus);
  return () => {
    syncListeners.delete(listener);
  };
}

export function getRemoteSyncStatus(): RemoteSyncStatus {
  return currentSyncStatus;
}

export function subscribeAppControlConfig(listener: Listener): () => void {
  listeners.add(listener);
  listener(currentConfig);
  return () => {
    listeners.delete(listener);
  };
}

export function getCachedAppControlConfig(): AppControlConfig {
  return currentConfig;
}

export async function loadAppControlConfig(): Promise<AppControlConfig> {
  try {
    const raw = await AsyncStorage.getItem(CONTROL_STORAGE_KEY);
    if (raw) {
      const parsed = normalizeAppControlConfig(JSON.parse(raw));
      notify(parsed);
    }
  } catch {
    // Keep default config
  }
  return currentConfig;
}

export async function fetchRemoteAppControlConfig(): Promise<AppControlConfig> {
  const baseUrl = getControlApiBaseUrl();
  if (!baseUrl) {
    notifySyncStatus("offline");
    return currentConfig;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const sep = baseUrl.includes("?") ? "&" : "?";
    const res = await fetch(`${baseUrl}/api/app-config${sep}_t=${Date.now()}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      notifySyncStatus("offline");
      return currentConfig;
    }
    const json = (await res.json()) as unknown;
    const remote = normalizeAppControlConfig(json);
    notifySyncStatus("online");

    if (JSON.stringify(remote) !== JSON.stringify(currentConfig)) {
      await AsyncStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(remote)).catch(() => undefined);
      notify(remote);
    }
  } catch {
    // Offline or backend not yet updated; keep local config cleanly
    notifySyncStatus("offline");
  }
  return currentConfig;
}

export async function getStoredAdminPin(): Promise<string> {
  try {
    const pin = await AsyncStorage.getItem(ADMIN_PIN_STORAGE_KEY);
    return pin && pin.trim().length >= 4 ? pin.trim() : DEFAULT_ADMIN_PIN;
  } catch {
    return DEFAULT_ADMIN_PIN;
  }
}

export async function verifyAdminPin(pinInput: string): Promise<{ ok: boolean; token?: string }> {
  const trimmed = pinInput.trim();
  if (!trimmed) return { ok: false };

  const baseUrl = getControlApiBaseUrl();
  if (baseUrl) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(`${baseUrl}/api/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: trimmed }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as { token?: string; config?: unknown };
        if (data.token) {
          await AsyncStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, data.token).catch(() => undefined);
          await AsyncStorage.setItem(ADMIN_PIN_STORAGE_KEY, trimmed).catch(() => undefined);
        }
        if (data.config) {
          const remote = normalizeAppControlConfig(data.config);
          await AsyncStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(remote)).catch(() => undefined);
          notify(remote);
        }
        return { ok: true, token: data.token };
      }
      if (res.status === 401 || res.status === 403) {
        return { ok: false };
      }
    } catch {
      // Fallback to local PIN verification if server unreachable/unupdated
    }
  }

  const localPin = await getStoredAdminPin();
  return { ok: trimmed === localPin };
}

export async function saveAdminControlConfig(
  nextConfig: AppControlConfig,
  adminPin?: string,
): Promise<{ config: AppControlConfig; syncedRemote: boolean }> {
  const normalized = normalizeAppControlConfig({
    ...nextConfig,
    updatedAt: new Date().toISOString(),
  });
  await AsyncStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(normalized));
  notify(normalized);

  const baseUrl = getControlApiBaseUrl();
  if (!baseUrl) {
    return { config: normalized, syncedRemote: false };
  }

  try {
    const token = await AsyncStorage.getItem(ADMIN_TOKEN_STORAGE_KEY).catch(() => null);
    const pin = adminPin || (await getStoredAdminPin());
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/admin/state`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "x-admin-pin": pin,
      },
      body: JSON.stringify(normalized),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const saved = normalizeAppControlConfig(await res.json());
      notifySyncStatus("online");
      await AsyncStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(saved)).catch(() => undefined);
      notify(saved);
      return { config: saved, syncedRemote: true };
    }
    notifySyncStatus("offline");
  } catch {
    notifySyncStatus("offline");
    // Keep local save
  }
  return { config: normalized, syncedRemote: false };
}

export async function changeAdminPin(currentPin: string, newPin: string): Promise<{ ok: boolean; syncedRemote: boolean; error?: string }> {
  const cleanNew = newPin.trim();
  if (cleanNew.length < 4 || cleanNew.length > 24) {
    return { ok: false, syncedRemote: false, error: "يجب أن يكون رمز الدخول من 4 إلى 24 حرفًا أو رقمًا." };
  }

  const verified = await verifyAdminPin(currentPin);
  if (!verified.ok) {
    return { ok: false, syncedRemote: false, error: "رمز الدخول الحالي غير صحيح." };
  }

  await AsyncStorage.setItem(ADMIN_PIN_STORAGE_KEY, cleanNew);
  const baseUrl = getControlApiBaseUrl();
  if (!baseUrl) return { ok: true, syncedRemote: false };

  try {
    const token = await AsyncStorage.getItem(ADMIN_TOKEN_STORAGE_KEY).catch(() => null);
    const res = await fetch(`${baseUrl}/api/admin/pin`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ currentPin: currentPin.trim(), newPin: cleanNew }),
    });
    if (res.ok) {
      const data = (await res.json()) as { token?: string };
      if (data.token) {
        await AsyncStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, data.token).catch(() => undefined);
      }
      return { ok: true, syncedRemote: true };
    }
  } catch {
    // Local change still saved
  }
  return { ok: true, syncedRemote: false };
}

export async function trackAdClick(adId: string): Promise<void> {
  const updatedAds = currentConfig.ads.map((ad) =>
    ad.id === adId ? { ...ad, clicks: ad.clicks + 1 } : ad,
  );
  const next = { ...currentConfig, ads: updatedAds };
  notify(next);
  await AsyncStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);

  const baseUrl = getControlApiBaseUrl();
  if (!baseUrl) return;
  try {
    await fetch(`${baseUrl}/api/ad-click/${encodeURIComponent(adId)}`, { method: "POST" });
  } catch {
    // Ignore analytics errors
  }
}

export async function resetAdminControlConfig(adminPin?: string): Promise<{ config: AppControlConfig; syncedRemote: boolean }> {
  return saveAdminControlConfig(
    {
      ...DEFAULT_APP_CONTROL_CONFIG,
      updatedAt: new Date().toISOString(),
    },
    adminPin,
  );
}

const MAX_AD_MEDIA_BYTES = 20 * 1024 * 1024;

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

function guessMediaExt(filename?: string, uri?: string, mimeType?: string | null): string {
  const mime = (mimeType || "").toLowerCase();
  if (mime.includes("mp4")) return ".mp4";
  if (mime.includes("webm")) return ".webm";
  if (mime.includes("quicktime")) return ".mov";
  if (mime.includes("png")) return ".png";
  if (mime.includes("webp")) return ".webp";
  if (mime.includes("gif")) return ".gif";
  if (mime.includes("jpeg") || mime.includes("jpg")) return ".jpg";
  if (mime.startsWith("video/")) return ".mp4";
  const match = (filename || uri || "").match(/\.(png|jpg|jpeg|webp|gif|mp4|mov|m4v|webm)$/i);
  return match ? match[0].toLowerCase() : ".jpg";
}

function safeFilenameWithExt(filename: string | undefined, ext: string): string {
  const base = (filename || "media").trim();
  if (/\.(png|jpg|jpeg|webp|gif|mp4|mov|m4v|webm)$/i.test(base)) {
    return base;
  }
  return `${base}${ext}`;
}

function safeParseJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function prepareTempUploadFile(
  sourceUri: string,
  filename?: string,
  knownSize?: number | null,
  mimeType?: string | null,
): Promise<{ ok: true; uri: string; cleanup: boolean; ext: string } | { ok: false; error: string }> {
  const ext = guessMediaExt(filename, sourceUri, mimeType);
  if (typeof knownSize === "number" && knownSize > MAX_AD_MEDIA_BYTES) {
    return {
      ok: false,
      error: `حجم الملف (${formatMb(knownSize)} ميجابايت) أكبر من الحد المسموح (20 ميجابايت). اختر ملفًا أصغر أو الصق رابطًا مباشرًا.`,
    };
  }
  if (typeof knownSize === "number" && knownSize <= 0) {
    return { ok: false, error: "الملف المختار فارغ أو تعذّر قراءة حجمه." };
  }

  // Copy content:// URIs asynchronously (off Android main thread) into cache
  let uploadUri = sourceUri;
  let cleanup = false;
  if (sourceUri.startsWith("content://") && FileSystem.cacheDirectory) {
    const tempDest = `${FileSystem.cacheDirectory}ad-up-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}${ext}`;
    try {
      await FileSystem.copyAsync({ from: sourceUri, to: tempDest });
      uploadUri = tempDest;
      cleanup = true;
    } catch {
      return { ok: false, error: "تعذّر قراءة الملف من الهاتف. جرّب اختيار ملف آخر من المعرض." };
    }
  }

  try {
    const info = await FileSystem.getInfoAsync(uploadUri);
    if (!info.exists) {
      if (cleanup) await FileSystem.deleteAsync(uploadUri, { idempotent: true }).catch(() => undefined);
      return { ok: false, error: "الملف المختار غير موجود أو تعذّر الوصول إليه." };
    }
    if (typeof info.size === "number" && info.size > MAX_AD_MEDIA_BYTES) {
      if (cleanup) await FileSystem.deleteAsync(uploadUri, { idempotent: true }).catch(() => undefined);
      return {
        ok: false,
        error: `حجم الملف (${formatMb(info.size)} ميجابايت) أكبر من الحد المسموح (20 ميجابايت). اختر ملفًا أصغر أو الصق رابطًا مباشرًا.`,
      };
    }
  } catch {
    // Proceed only if size was already confirmed safe
    if (typeof knownSize !== "number" || knownSize > MAX_AD_MEDIA_BYTES) {
      if (cleanup) await FileSystem.deleteAsync(uploadUri, { idempotent: true }).catch(() => undefined);
      return { ok: false, error: "تعذّر التحقق من حجم الملف. اختر ملفًا أصغر من 20 ميجابايت." };
    }
  }

  return { ok: true, uri: uploadUri, cleanup, ext };
}

export async function uploadAdMediaFile(
  sourceUri: string,
  filename?: string,
  knownSize?: number | null,
  mimeType?: string | null,
): Promise<{ url: string; uploadedRemote: boolean; error?: string }> {
  const prepared = await prepareTempUploadFile(sourceUri, filename, knownSize, mimeType);
  if (!prepared.ok) {
    return { url: "", uploadedRemote: false, error: prepared.error };
  }

  const baseDir = FileSystem.documentDirectory;
  let localUri = prepared.uri;
  if (baseDir) {
    const mediaDir = `${baseDir}ad-media/`;
    await FileSystem.makeDirectoryAsync(mediaDir, { intermediates: true }).catch(() => undefined);
    const dest = `${mediaDir}ad-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}${prepared.ext}`;
    try {
      await FileSystem.copyAsync({ from: prepared.uri, to: dest });
      localUri = dest;
    } catch {
      localUri = prepared.uri;
    }
  }

  const baseUrl = getControlApiBaseUrl();
  try {
    const token = await AsyncStorage.getItem(ADMIN_TOKEN_STORAGE_KEY).catch(() => null);
    const pin = await getStoredAdminPin();
    const safeName = encodeURIComponent(safeFilenameWithExt(filename, prepared.ext));
    const result = await FileSystem.uploadAsync(
      `${baseUrl}/api/admin/upload-binary?filename=${safeName}`,
      prepared.uri,
      {
        httpMethod: "POST",
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: {
          "Content-Type": "application/octet-stream",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          "x-admin-pin": pin,
        },
      },
    );
    const data = safeParseJson<{ ok?: boolean; url?: string; error?: string }>(result.body);
    if (result.status >= 200 && result.status < 300 && data?.url && /^https?:\/\//i.test(data.url)) {
      return { url: data.url, uploadedRemote: true };
    }
    return { url: localUri, uploadedRemote: false, error: data?.error || "تعذّر رفع الملف إلى السيرفر." };
  } catch {
    return { url: localUri, uploadedRemote: false, error: "تعذّر الاتصال بالسيرفر لرفع الملف." };
  } finally {
    if (prepared.cleanup) {
      await FileSystem.deleteAsync(prepared.uri, { idempotent: true }).catch(() => undefined);
    }
  }
}

export async function uploadPublicAdMedia(
  sourceUri: string,
  filename?: string,
  knownSize?: number | null,
  mimeType?: string | null,
): Promise<{ url: string; error?: string }> {
  const prepared = await prepareTempUploadFile(sourceUri, filename, knownSize, mimeType);
  if (!prepared.ok) {
    return { url: "", error: prepared.error };
  }

  const baseUrl = getControlApiBaseUrl();
  try {
    const safeName = encodeURIComponent(safeFilenameWithExt(filename, prepared.ext));
    const result = await FileSystem.uploadAsync(
      `${baseUrl}/api/ads/upload-binary?filename=${safeName}`,
      prepared.uri,
      {
        httpMethod: "POST",
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: {
          "Content-Type": "application/octet-stream",
        },
      },
    );
    const data = safeParseJson<{ ok?: boolean; url?: string; error?: string }>(result.body);
    if (result.status >= 200 && result.status < 300 && data?.url) {
      return { url: data.url };
    }
    return { url: "", error: data?.error || "تعذّر رفع الملف إلى السيرفر. تأكد أن حجمه 20 ميجابايت أو أقل." };
  } catch {
    return { url: "", error: "تعذّر الاتصال بالسيرفر لرفع الملف. تأكد من الإنترنت وحاول مجددًا." };
  } finally {
    if (prepared.cleanup) {
      await FileSystem.deleteAsync(prepared.uri, { idempotent: true }).catch(() => undefined);
    }
  }
}

export type SubmitAdPayload = {
  adType: "text" | "banner" | "image" | "video";
  title: string;
  subtitle: string;
  fullDescription: string;
  advertiserName: string;
  contactPhone: string;
  targetUrl: string;
  promoCode: string;
  accentColor: string;
  banners: string[];
  flashMediaUrl: string;
  requestedDays: number;
};

export async function submitUserAdRequest(
  payload: SubmitAdPayload,
): Promise<{
  ok: boolean;
  submission?: import("@/shared/app-control").AdSubmissionItem;
  error?: string;
}> {
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(`${baseUrl}/api/ads/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const data = (await res.json()) as {
      ok?: boolean;
      submission?: import("@/shared/app-control").AdSubmissionItem;
      error?: string;
    };
    if (res.ok && data.ok && data.submission) {
      return { ok: true, submission: data.submission };
    }
    return { ok: false, error: data.error || "تعذّر إرسال طلب الإعلان." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر. تأكد من الإنترنت وحاول مجددًا." };
  }
}

export async function fetchPendingAdSubmissions(): Promise<{
  ok: boolean;
  submissions: import("@/shared/app-control").AdSubmissionItem[];
}> {
  const baseUrl = getControlApiBaseUrl();
  try {
    const token = await AsyncStorage.getItem(ADMIN_TOKEN_STORAGE_KEY).catch(() => null);
    const pin = await getStoredAdminPin();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/admin/submissions?_t=${Date.now()}`, {
      headers: {
        Accept: "application/json",
        "Cache-Control": "no-cache",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "x-admin-pin": pin,
      },
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, submissions: [] };
    const data = (await res.json()) as {
      ok?: boolean;
      submissions?: import("@/shared/app-control").AdSubmissionItem[];
    };
    return { ok: true, submissions: Array.isArray(data.submissions) ? data.submissions : [] };
  } catch {
    return { ok: false, submissions: [] };
  }
}

export async function approveAdSubmission(
  submissionId: string,
  overrides: Record<string, unknown>,
): Promise<{ ok: boolean; config?: AppControlConfig; error?: string }> {
  const baseUrl = getControlApiBaseUrl();
  try {
    const token = await AsyncStorage.getItem(ADMIN_TOKEN_STORAGE_KEY).catch(() => null);
    const pin = await getStoredAdminPin();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(
      `${baseUrl}/api/admin/submissions/${encodeURIComponent(submissionId)}/approve`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          "x-admin-pin": pin,
        },
        body: JSON.stringify(overrides),
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    const data = (await res.json()) as { ok?: boolean; config?: unknown; error?: string };
    if (res.ok && data.ok && data.config) {
      const normalized = normalizeAppControlConfig(data.config);
      await AsyncStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(normalized)).catch(() => undefined);
      notify(normalized);
      notifySyncStatus("online");
      return { ok: true, config: normalized };
    }
    return { ok: false, error: data.error || "تعذّر الموافقة على الطلب." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر للموافقة على الإعلان." };
  }
}

export async function deleteAdSubmission(
  submissionId: string,
): Promise<{ ok: boolean; error?: string }> {
  const baseUrl = getControlApiBaseUrl();
  try {
    const token = await AsyncStorage.getItem(ADMIN_TOKEN_STORAGE_KEY).catch(() => null);
    const pin = await getStoredAdminPin();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(
      `${baseUrl}/api/admin/submissions/${encodeURIComponent(submissionId)}`,
      {
        method: "DELETE",
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          "x-admin-pin": pin,
        },
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: data.error || "تعذّر حذف الطلب." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر لحذف الطلب." };
  }
}
