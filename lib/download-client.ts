import Constants from "expo-constants";
import { Platform } from "react-native";
import type { VideoPlatform } from "@/lib/share-url";

export type QualityOption = { id: string; label: string };
export type VideoInfo = {
  title: string;
  duration: number | null;
  platform: VideoPlatform;
  qualities: QualityOption[];
};
export type DownloadStatus = {
  id: string;
  state: "queued" | "downloading" | "completed" | "failed";
  progress: number;
  title: string;
  fileUrl?: string;
  filename?: string;
  error?: string;
};

function getApiBase(): string {
  const configured = String(
    Constants.expoConfig?.extra?.apiBaseUrl ||
    process.env.EXPO_PUBLIC_API_BASE_URL ||
    "",
  ).trim();
  if (configured) return configured.replace(/\/$/, "");
  if (__DEV__) return Platform.OS === "android" ? "http://10.0.2.2:3000" : "http://localhost:3000";
  return "";
}

async function requestJson<T>(path: string, body?: object): Promise<T> {
  const apiBase = getApiBase();
  if (!apiBase) {
    throw new Error("خدمة التنزيل غير مهيأة لهذا الإصدار. يلزم إعداد عنوان خادم HTTPS ثم بناء التطبيق من جديد.");
  }
  const response = await fetch(`${apiBase}${path}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data?.message === "string" ? data.message : "تعذّر الاتصال بخدمة التنزيل.");
  }
  return data as T;
}

export function inspectVideo(url: string): Promise<VideoInfo> {
  return requestJson<VideoInfo>("/api/video/info", { url });
}

export function startRemoteDownload(url: string, quality: string, title: string): Promise<{ id: string; title: string }> {
  return requestJson<{ id: string; title: string }>("/api/downloads", { url, quality, title });
}

export function getRemoteDownload(id: string): Promise<DownloadStatus> {
  return requestJson<DownloadStatus>(`/api/downloads/${encodeURIComponent(id)}`);
}

export function getRemoteFileUrl(id: string): string {
  return `${getApiBase()}/api/downloads/${encodeURIComponent(id)}/file`;
}
