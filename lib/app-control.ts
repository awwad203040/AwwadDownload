import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import {
  DEFAULT_APP_CONTROL_CONFIG,
  normalizeAppControlConfig,
  type ActivationGateConfig,
  type ActivationRequestRecord,
  type AdBannerItem,
  type AdSubmissionItem,
  type AdminDashboardStats,
  type AppControlConfig,
  type BroadcastMessage,
  type DeviceConversation,
  type PublicActivationState,
} from "@/shared/app-control";

/**
 * Live persistent backend hosted on Google Cloud Run + Firestore.
 */
export const LIVE_CONTROL_API_BASE_URL =
  "https://awwad-download-api-546679920648.europe-west2.run.app";

export function getControlApiBaseUrl(): string {
  const override = process.env.EXPO_PUBLIC_CONTROL_API_URL?.trim();
  return (override || LIVE_CONTROL_API_BASE_URL).replace(/\/+$/, "");
}

const CONTROL_STORAGE_KEY = "awadload.control-config.v1";
const ADMIN_SESSION_STORAGE_KEY = "awadload.admin-session.v2";

export type RemoteSyncStatus = "unknown" | "online" | "offline";
export type AdminSession = {
  token: string;
  email: string;
  expiresAt: string;
};

type Listener = (config: AppControlConfig) => void;
type SyncStatusListener = (status: RemoteSyncStatus) => void;
type AdminSessionListener = (session: AdminSession | null) => void;

const listeners = new Set<Listener>();
const syncListeners = new Set<SyncStatusListener>();
const sessionListeners = new Set<AdminSessionListener>();

let currentConfig: AppControlConfig = DEFAULT_APP_CONTROL_CONFIG;
let currentSyncStatus: RemoteSyncStatus = "unknown";
let currentAdminSession: AdminSession | null = null;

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

function notifyAdminSession(session: AdminSession | null) {
  currentAdminSession = session;
  sessionListeners.forEach((fn) => {
    try {
      fn(session);
    } catch {
      // Ignore subscriber errors
    }
  });
}

async function readSecureItem(key: string): Promise<string | null> {
  if (Platform.OS !== "web") {
    try {
      return await SecureStore.getItemAsync(key);
    } catch {
      // Fall back to AsyncStorage
    }
  }
  return AsyncStorage.getItem(key).catch(() => null);
}

async function writeSecureItem(key: string, value: string): Promise<void> {
  if (Platform.OS !== "web") {
    try {
      await SecureStore.setItemAsync(key, value);
      return;
    } catch {
      // Fall back to AsyncStorage
    }
  }
  await AsyncStorage.setItem(key, value).catch(() => undefined);
}

async function deleteSecureItem(key: string): Promise<void> {
  if (Platform.OS !== "web") {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      // Ignore
    }
  }
  await AsyncStorage.removeItem(key).catch(() => undefined);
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

export function subscribeAdminSession(listener: AdminSessionListener): () => void {
  sessionListeners.add(listener);
  listener(currentAdminSession);
  return () => {
    sessionListeners.delete(listener);
  };
}

export function getCachedAppControlConfig(): AppControlConfig {
  return currentConfig;
}

export function getCachedAdminSession(): AdminSession | null {
  return currentAdminSession;
}

export async function loadStoredAdminSession(): Promise<AdminSession | null> {
  try {
    const raw = await readSecureItem(ADMIN_SESSION_STORAGE_KEY);
    if (!raw) {
      notifyAdminSession(null);
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<AdminSession>;
    if (!parsed.token || !parsed.email || !parsed.expiresAt) {
      await deleteSecureItem(ADMIN_SESSION_STORAGE_KEY);
      notifyAdminSession(null);
      return null;
    }
    if (Date.parse(parsed.expiresAt) <= Date.now()) {
      await deleteSecureItem(ADMIN_SESSION_STORAGE_KEY);
      notifyAdminSession(null);
      return null;
    }
    const session: AdminSession = {
      token: parsed.token,
      email: parsed.email,
      expiresAt: parsed.expiresAt,
    };
    notifyAdminSession(session);
    return session;
  } catch {
    notifyAdminSession(null);
    return null;
  }
}

export async function logoutAdmin(): Promise<void> {
  await deleteSecureItem(ADMIN_SESSION_STORAGE_KEY);
  notifyAdminSession(null);
}

async function getAdminAuthHeaders(): Promise<Record<string, string> | null> {
  const session = currentAdminSession ?? (await loadStoredAdminSession());
  if (!session?.token) return null;
  if (Date.parse(session.expiresAt) <= Date.now()) {
    await logoutAdmin();
    return null;
  }
  return { Authorization: `Bearer ${session.token}` };
}

export async function loginAsAdmin(
  email: string,
  password: string,
): Promise<{ ok: boolean; session?: AdminSession; error?: string; retryAfterSeconds?: number }> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    return { ok: false, error: "أدخل البريد الإلكتروني وكلمة المرور." };
  }
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: cleanEmail, password }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      token?: string;
      email?: string;
      expiresAt?: string;
      config?: unknown;
      error?: string;
      retryAfterSeconds?: number;
    };
    if (res.ok && data.token && data.email && data.expiresAt) {
      const session: AdminSession = {
        token: data.token,
        email: data.email,
        expiresAt: data.expiresAt,
      };
      await writeSecureItem(ADMIN_SESSION_STORAGE_KEY, JSON.stringify(session));
      notifyAdminSession(session);
      if (data.config) {
        const normalized = normalizeAppControlConfig(data.config);
        await AsyncStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(normalized)).catch(() => undefined);
        notify(normalized);
      }
      return { ok: true, session };
    }
    return {
      ok: false,
      error: data.error || "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
      retryAfterSeconds: data.retryAfterSeconds,
    };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر للتحقق من حساب المسؤول." };
  }
}

export async function verifyAdminSessionWithServer(): Promise<{ ok: boolean; email?: string }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false };
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(`${baseUrl}/api/admin/me`, {
      headers: { Accept: "application/json", ...headers },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false };
    }
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as { ok?: boolean; email?: string };
    return { ok: data.ok === true, email: data.email };
  } catch {
    return { ok: false };
  }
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
    notifySyncStatus("offline");
  }
  return currentConfig;
}

export async function fetchAdminControlState(): Promise<{ ok: boolean; config?: AppControlConfig; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true };
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/admin/state?_t=${Date.now()}`, {
      headers: { Accept: "application/json", "Cache-Control": "no-cache", ...headers },
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true };
    }
    if (!res.ok) {
      notifySyncStatus("offline");
      return { ok: false };
    }
    const config = normalizeAppControlConfig(await res.json());
    notifySyncStatus("online");
    return { ok: true, config };
  } catch {
    notifySyncStatus("offline");
    return { ok: false };
  }
}

export async function fetchAdminStats(): Promise<{ ok: boolean; stats?: AdminDashboardStats; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true };
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/admin/stats?_t=${Date.now()}`, {
      headers: { Accept: "application/json", ...headers },
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true };
    }
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as { ok?: boolean; stats?: AdminDashboardStats };
    return data.ok && data.stats ? { ok: true, stats: data.stats } : { ok: false };
  } catch {
    return { ok: false };
  }
}

export async function saveAdminControlConfig(
  nextConfig: AppControlConfig,
): Promise<{ config: AppControlConfig; syncedRemote: boolean; unauthorized?: boolean }> {
  const normalized = normalizeAppControlConfig({
    ...nextConfig,
    updatedAt: new Date().toISOString(),
  });
  const headers = await getAdminAuthHeaders();
  if (!headers) {
    return { config: normalized, syncedRemote: false, unauthorized: true };
  }
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/admin/state`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(normalized),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { config: normalized, syncedRemote: false, unauthorized: true };
    }
    if (res.ok) {
      const saved = normalizeAppControlConfig(await res.json());
      notifySyncStatus("online");
      void fetchRemoteAppControlConfig();
      return { config: saved, syncedRemote: true };
    }
    notifySyncStatus("offline");
  } catch {
    notifySyncStatus("offline");
  }
  return { config: normalized, syncedRemote: false };
}

export async function saveAdminVideoPolicy(
  policy: AppControlConfig["videoPolicy"],
): Promise<{
  ok: boolean;
  config?: AppControlConfig;
  error?: string;
  unauthorized?: boolean;
}> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/admin/video-policy`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(policy),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      config?: unknown;
      error?: string;
    };
    if (res.ok && data.ok && data.config) {
      const saved = normalizeAppControlConfig(data.config);
      await AsyncStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(saved)).catch(() => undefined);
      notifySyncStatus("online");
      notify(saved);
      void fetchRemoteAppControlConfig();
      return { ok: true, config: saved };
    }
    return { ok: false, error: data.error || "تعذّر حفظ سياسة أنواع الفيديوهات." };
  } catch {
    notifySyncStatus("offline");
    return { ok: false, error: "تعذّر الاتصال بالسيرفر لحفظ سياسة أنواع الفيديوهات." };
  }
}

export async function createAdminAd(
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; ad?: AdBannerItem; config?: AppControlConfig; error?: string; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  const baseUrl = getControlApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/admin/ads`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(payload),
    });
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; ad?: AdBannerItem; config?: unknown; error?: string };
    if (res.ok && data.ok && data.config) {
      return { ok: true, ad: data.ad, config: normalizeAppControlConfig(data.config) };
    }
    return { ok: false, error: data.error || "تعذّر إضافة الإعلان." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر." };
  }
}

export async function updateAdminAd(
  adId: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; ad?: AdBannerItem; config?: AppControlConfig; error?: string; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  const baseUrl = getControlApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/admin/ads/${encodeURIComponent(adId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(payload),
    });
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; ad?: AdBannerItem; config?: unknown; error?: string };
    if (res.ok && data.ok && data.config) {
      void fetchRemoteAppControlConfig();
      return { ok: true, ad: data.ad, config: normalizeAppControlConfig(data.config) };
    }
    return { ok: false, error: data.error || "تعذّر تعديل الإعلان." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر." };
  }
}

export async function approveAndPublishAdminAd(
  adId: string,
  overrides: Record<string, unknown> = {},
): Promise<{ ok: boolean; ad?: AdBannerItem; config?: AppControlConfig; error?: string; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  const baseUrl = getControlApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/admin/ads/${encodeURIComponent(adId)}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(overrides),
    });
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; ad?: AdBannerItem; config?: unknown; error?: string };
    if (res.ok && data.ok && data.config) {
      void fetchRemoteAppControlConfig();
      return { ok: true, ad: data.ad, config: normalizeAppControlConfig(data.config) };
    }
    return { ok: false, error: data.error || "تعذّر اعتماد ونشر الإعلان." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر." };
  }
}

export async function toggleAdminAdActive(
  adId: string,
  isActive: boolean,
): Promise<{ ok: boolean; config?: AppControlConfig; error?: string; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  const baseUrl = getControlApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/admin/ads/${encodeURIComponent(adId)}/toggle`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ isActive }),
    });
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; config?: unknown; error?: string };
    if (res.ok && data.ok && data.config) {
      void fetchRemoteAppControlConfig();
      return { ok: true, config: normalizeAppControlConfig(data.config) };
    }
    return { ok: false, error: data.error || "تعذّر تغيير حالة الإعلان." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر." };
  }
}

export async function deleteAdminAd(
  adId: string,
): Promise<{ ok: boolean; config?: AppControlConfig; error?: string; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  const baseUrl = getControlApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/admin/ads/${encodeURIComponent(adId)}`, {
      method: "DELETE",
      headers,
    });
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; config?: unknown; error?: string };
    if (res.ok && data.ok && data.config) {
      void fetchRemoteAppControlConfig();
      return { ok: true, config: normalizeAppControlConfig(data.config) };
    }
    return { ok: false, error: data.error || "تعذّر حذف الإعلان." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر." };
  }
}

export async function fetchBroadcasts(): Promise<BroadcastMessage[]> {
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(`${baseUrl}/api/broadcasts?_t=${Date.now()}`, {
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as { ok?: boolean; broadcasts?: BroadcastMessage[] };
    return Array.isArray(data.broadcasts) ? data.broadcasts : [];
  } catch {
    return [];
  }
}

export async function sendAdminBroadcast(
  title: string,
  body: string,
): Promise<{ ok: boolean; broadcast?: BroadcastMessage; error?: string; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  const baseUrl = getControlApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/admin/broadcasts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ title, body }),
    });
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; broadcast?: BroadcastMessage; error?: string };
    return res.ok && data.ok ? { ok: true, broadcast: data.broadcast } : { ok: false, error: data.error || "تعذّر إرسال الرسالة العامة." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر." };
  }
}

export async function deleteAdminBroadcast(id: string): Promise<{ ok: boolean; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true };
  const baseUrl = getControlApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/admin/broadcasts/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers,
    });
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true };
    }
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}

export async function fetchDeviceConversation(deviceId: string): Promise<DeviceConversation | null> {
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(`${baseUrl}/api/messages?deviceId=${encodeURIComponent(deviceId)}&_t=${Date.now()}`, {
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; conversation?: DeviceConversation };
    return data.ok && data.conversation ? data.conversation : null;
  } catch {
    return null;
  }
}

export async function sendDeviceMessage(
  deviceId: string,
  text: string,
): Promise<{ ok: boolean; conversation?: DeviceConversation; error?: string }> {
  const baseUrl = getControlApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, text }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; conversation?: DeviceConversation; error?: string };
    return res.ok && data.ok
      ? { ok: true, conversation: data.conversation }
      : { ok: false, error: data.error || "تعذّر إرسال الرسالة." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر." };
  }
}

export async function markDeviceMessagesRead(deviceId: string): Promise<void> {
  const baseUrl = getControlApiBaseUrl();
  await fetch(`${baseUrl}/api/messages/read`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceId }),
  }).catch(() => undefined);
}

export async function fetchAdminConversations(): Promise<{
  ok: boolean;
  conversations: DeviceConversation[];
  totalUnread: number;
  unauthorized?: boolean;
}> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, conversations: [], totalUnread: 0, unauthorized: true };
  const baseUrl = getControlApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/admin/messages?_t=${Date.now()}`, {
      headers: { Accept: "application/json", ...headers },
      cache: "no-store",
    });
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, conversations: [], totalUnread: 0, unauthorized: true };
    }
    if (!res.ok) return { ok: false, conversations: [], totalUnread: 0 };
    const data = (await res.json()) as {
      ok?: boolean;
      totalUnread?: number;
      conversations?: DeviceConversation[];
    };
    return {
      ok: true,
      totalUnread: data.totalUnread || 0,
      conversations: Array.isArray(data.conversations) ? data.conversations : [],
    };
  } catch {
    return { ok: false, conversations: [], totalUnread: 0 };
  }
}

export async function replyAdminConversation(
  deviceId: string,
  text: string,
): Promise<{ ok: boolean; conversation?: DeviceConversation; error?: string; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول." };
  const baseUrl = getControlApiBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/api/admin/messages/${encodeURIComponent(deviceId)}/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ text }),
    });
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; conversation?: DeviceConversation; error?: string };
    return res.ok && data.ok
      ? { ok: true, conversation: data.conversation }
      : { ok: false, error: data.error || "تعذّر إرسال الرد." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر." };
  }
}

export async function markAdminConversationRead(deviceId: string): Promise<void> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return;
  const baseUrl = getControlApiBaseUrl();
  await fetch(`${baseUrl}/api/admin/messages/${encodeURIComponent(deviceId)}/read`, {
    method: "POST",
    headers,
  }).catch(() => undefined);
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

export async function resetAdminControlConfig(): Promise<{ config: AppControlConfig; syncedRemote: boolean; unauthorized?: boolean }> {
  return saveAdminControlConfig({
    ...DEFAULT_APP_CONTROL_CONFIG,
    updatedAt: new Date().toISOString(),
  });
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

  const headers = await getAdminAuthHeaders();
  if (!headers) {
    if (prepared.cleanup) await FileSystem.deleteAsync(prepared.uri, { idempotent: true }).catch(() => undefined);
    return { url: "", uploadedRemote: false, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  }

  const baseUrl = getControlApiBaseUrl();
  try {
    const safeName = encodeURIComponent(safeFilenameWithExt(filename, prepared.ext));
    const result = await FileSystem.uploadAsync(
      `${baseUrl}/api/admin/upload-binary?filename=${safeName}`,
      prepared.uri,
      {
        httpMethod: "POST",
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: {
          "Content-Type": "application/octet-stream",
          ...headers,
        },
      },
    );
    const data = safeParseJson<{ ok?: boolean; url?: string; error?: string }>(result.body);
    if (result.status >= 200 && result.status < 300 && data?.url && /^https?:\/\//i.test(data.url)) {
      return { url: data.url, uploadedRemote: true };
    }
    return { url: "", uploadedRemote: false, error: data?.error || "تعذّر رفع الملف إلى السيرفر." };
  } catch {
    return { url: "", uploadedRemote: false, error: "تعذّر الاتصال بالسيرفر لرفع الملف." };
  } finally {
    if (prepared.cleanup) {
      await FileSystem.deleteAsync(prepared.uri, { idempotent: true }).catch(() => undefined);
    }
  }
}

export async function fetchPendingAdSubmissions(): Promise<{
  ok: boolean;
  submissions: AdSubmissionItem[];
  unauthorized?: boolean;
}> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, submissions: [], unauthorized: true };
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/admin/submissions?_t=${Date.now()}`, {
      headers: { Accept: "application/json", "Cache-Control": "no-cache", ...headers },
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, submissions: [], unauthorized: true };
    }
    if (!res.ok) return { ok: false, submissions: [] };
    const data = (await res.json()) as { ok?: boolean; submissions?: AdSubmissionItem[] };
    return { ok: true, submissions: Array.isArray(data.submissions) ? data.submissions : [] };
  } catch {
    return { ok: false, submissions: [] };
  }
}

export async function approveAdSubmission(
  submissionId: string,
  overrides: Record<string, unknown>,
): Promise<{ ok: boolean; config?: AppControlConfig; error?: string; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(
      `${baseUrl}/api/admin/submissions/${encodeURIComponent(submissionId)}/approve`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(overrides),
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    const data = (await res.json()) as { ok?: boolean; config?: unknown; error?: string };
    if (res.ok && data.ok && data.config) {
      const normalized = normalizeAppControlConfig(data.config);
      void fetchRemoteAppControlConfig();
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
): Promise<{ ok: boolean; error?: string; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(
      `${baseUrl}/api/admin/submissions/${encodeURIComponent(submissionId)}`,
      { method: "DELETE", headers, signal: controller.signal },
    );
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: data.error || "تعذّر حذف الطلب." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر لحذف الطلب." };
  }
}

export type AdminActivationItem = ActivationRequestRecord & {
  whatsappSendUrl?: string;
};

const ACTIVATION_CACHE_KEY = "awadload.activation-state.v1";

export async function loadCachedActivationState(deviceId: string): Promise<PublicActivationState | null> {
  try {
    const raw = await AsyncStorage.getItem(ACTIVATION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PublicActivationState;
    if (parsed && parsed.deviceId === deviceId) return parsed;
    return null;
  } catch {
    return null;
  }
}

async function saveCachedActivationState(state: PublicActivationState): Promise<void> {
  try {
    await AsyncStorage.setItem(ACTIVATION_CACHE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage error
  }
}

export async function fetchDeviceActivationStatus(deviceId: string): Promise<{
  ok: boolean;
  enabled: boolean;
  adminWhatsapp: string;
  message: string;
  state: PublicActivationState | null;
}> {
  const fallbackConfig = currentConfig.activationGate;
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(
      `${baseUrl}/api/activation/status?deviceId=${encodeURIComponent(deviceId)}&_t=${Date.now()}`,
      { cache: "no-store", signal: controller.signal },
    );
    clearTimeout(timer);
    if (!res.ok) {
      return {
        ok: false,
        enabled: fallbackConfig.enabled,
        adminWhatsapp: fallbackConfig.adminWhatsapp,
        message: fallbackConfig.message,
        state: await loadCachedActivationState(deviceId),
      };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      enabled?: boolean;
      adminWhatsapp?: string;
      message?: string;
      state?: PublicActivationState;
    };
    if (data.state) {
      await saveCachedActivationState(data.state);
    }
    return {
      ok: true,
      enabled: data.enabled === true,
      adminWhatsapp: data.adminWhatsapp || fallbackConfig.adminWhatsapp,
      message: data.message || fallbackConfig.message,
      state: data.state || null,
    };
  } catch {
    return {
      ok: false,
      enabled: fallbackConfig.enabled,
      adminWhatsapp: fallbackConfig.adminWhatsapp,
      message: fallbackConfig.message,
      state: await loadCachedActivationState(deviceId),
    };
  }
}

export async function submitActivationRequest(params: {
  deviceId: string;
  phone: string;
  name?: string;
  platform?: string;
}): Promise<{ ok: boolean; state?: PublicActivationState; whatsappContactUrl?: string; error?: string }> {
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/activation/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: params.deviceId,
        phone: params.phone,
        name: params.name || "",
        platform: params.platform || Platform.OS,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      state?: PublicActivationState;
      whatsappContactUrl?: string;
      error?: string;
    };
    if (data.state) await saveCachedActivationState(data.state);
    if (res.ok && data.ok) {
      return { ok: true, state: data.state, whatsappContactUrl: data.whatsappContactUrl || data.state?.whatsappContactUrl };
    }
    return { ok: false, state: data.state, error: data.error || "تعذّر تسجيل رقم الهاتف." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر لتسجيل الرقم." };
  }
}

export async function verifyActivationCode(params: {
  deviceId: string;
  code: string;
  platform?: string;
}): Promise<{ ok: boolean; activated?: boolean; state?: PublicActivationState; error?: string }> {
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/activation/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId: params.deviceId,
        code: params.code,
        platform: params.platform || Platform.OS,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      activated?: boolean;
      state?: PublicActivationState;
      error?: string;
    };
    if (data.state) await saveCachedActivationState(data.state);
    if (res.ok && data.ok && data.activated) {
      return { ok: true, activated: true, state: data.state };
    }
    return { ok: false, error: data.error || "كود التفعيل غير صحيح." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر للتحقق من الكود." };
  }
}

export async function saveAdminActivationGate(
  gate: Partial<ActivationGateConfig>,
): Promise<{ ok: boolean; config?: AppControlConfig; error?: string; unauthorized?: boolean }> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/admin/activation-gate`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(gate),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; config?: unknown; error?: string };
    if (res.ok && data.ok && data.config) {
      const normalized = normalizeAppControlConfig(data.config);
      await AsyncStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(normalized)).catch(() => undefined);
      notify(normalized);
      notifySyncStatus("online");
      return { ok: true, config: normalized };
    }
    return { ok: false, error: data.error || "تعذّر حفظ إعدادات التفعيل." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر." };
  }
}

export async function fetchAdminActivations(): Promise<{
  ok: boolean;
  requests: AdminActivationItem[];
  pendingCount: number;
  unauthorized?: boolean;
}> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, requests: [], pendingCount: 0, unauthorized: true };
  const baseUrl = getControlApiBaseUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/api/admin/activations?_t=${Date.now()}`, {
      headers,
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, requests: [], pendingCount: 0, unauthorized: true };
    }
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      requests?: AdminActivationItem[];
      pendingCount?: number;
    };
    if (res.ok && data.ok) {
      return {
        ok: true,
        requests: Array.isArray(data.requests) ? data.requests : [],
        pendingCount: Number(data.pendingCount || 0),
      };
    }
    return { ok: false, requests: [], pendingCount: 0 };
  } catch {
    return { ok: false, requests: [], pendingCount: 0 };
  }
}

async function adminActivationAction(
  deviceId: string,
  action: "approve" | "activate-direct" | "block" | "delete",
  payload?: Record<string, unknown>,
): Promise<{
  ok: boolean;
  activationCode?: string;
  maxDevices?: number;
  allowedPlatforms?: "both" | "android" | "windows";
  whatsappSendUrl?: string;
  request?: AdminActivationItem;
  error?: string;
  unauthorized?: boolean;
}> {
  const headers = await getAdminAuthHeaders();
  if (!headers) return { ok: false, unauthorized: true, error: "يرجى تسجيل الدخول كمسؤول أولًا." };
  const baseUrl = getControlApiBaseUrl();
  const isDelete = action === "delete";
  const url = isDelete
    ? `${baseUrl}/api/admin/activations/${encodeURIComponent(deviceId)}`
    : `${baseUrl}/api/admin/activations/${encodeURIComponent(deviceId)}/${action}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(url, {
      method: isDelete ? "DELETE" : "POST",
      headers: payload ? { "Content-Type": "application/json", ...headers } : headers,
      ...(payload ? { body: JSON.stringify(payload) } : {}),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      await logoutAdmin();
      return { ok: false, unauthorized: true, error: "انتهت جلسة المسؤول." };
    }
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      activationCode?: string;
      maxDevices?: number;
      allowedPlatforms?: "both" | "android" | "windows";
      whatsappSendUrl?: string;
      request?: AdminActivationItem;
      error?: string;
    };
    if (res.ok && data.ok) return { ok: true, ...data };
    return { ok: false, error: data.error || "تعذّر تنفيذ الإجراء." };
  } catch {
    return { ok: false, error: "تعذّر الاتصال بالسيرفر." };
  }
}

export const approveAdminActivation = (
  deviceId: string,
  options?: { maxDevices?: number; allowedPlatforms?: "both" | "android" | "windows" },
) => adminActivationAction(deviceId, "approve", options);
export const directActivateAdminDevice = (deviceId: string) => adminActivationAction(deviceId, "activate-direct");
export const blockAdminActivation = (deviceId: string) => adminActivationAction(deviceId, "block");
export const deleteAdminActivation = (deviceId: string) => adminActivationAction(deviceId, "delete");

