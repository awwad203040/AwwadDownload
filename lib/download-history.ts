import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";
import type { VideoPlatform } from "@/lib/share-url";

const STORAGE_KEY = "awadload.downloads.v1";

export type DownloadState = "downloading" | "completed" | "failed";
export type DownloadRecord = {
  id: string;
  title: string;
  sourceUrl: string;
  platform: VideoPlatform;
  quality: string;
  createdAt: string;
  state: DownloadState;
  progress: number;
  localUri?: string;
  mediaAssetId?: string;
  error?: string;
};

let records: DownloadRecord[] = [];
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
const persist = async () => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(records));

export async function loadDownloadHistory(): Promise<void> {
  if (loaded) return;
  if (!loading) {
    loading = AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (stored) {
          const parsed = JSON.parse(stored) as DownloadRecord[];
          records = Array.isArray(parsed)
            ? parsed.filter((item) => item && typeof item.id === "string" && typeof item.localUri === "string")
              .map((item) => ({ ...item, sourceUrl: "local-import" }))
            : [];
          return persist().catch(() => undefined);
        }
      })
      .catch(() => { records = []; })
      .finally(() => { loaded = true; notify(); });
  }
  await loading;
}

export function useDownloadHistory(): DownloadRecord[] {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => records,
    () => records,
  );
}

export async function addDownload(record: DownloadRecord): Promise<void> {
  const previous = records.find((item) => item.id === record.id);
  records = [record, ...records.filter((item) => item.id !== record.id)];
  try {
    await persist();
  } catch (error) {
    records = records.filter((item) => item.id !== record.id);
    if (previous) records = [previous, ...records];
    notify();
    throw error;
  }
  notify();
}

export async function updateDownload(id: string, patch: Partial<DownloadRecord>): Promise<void> {
  records = records.map((item) => item.id === id ? { ...item, ...patch } : item);
  notify();
  await persist();
}

export async function removeDownload(id: string): Promise<DownloadRecord | undefined> {
  const removed = records.find((item) => item.id === id);
  records = records.filter((item) => item.id !== id);
  notify();
  await persist();
  return removed;
}
