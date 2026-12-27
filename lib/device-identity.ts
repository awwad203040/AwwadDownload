import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { getControlApiBaseUrl } from "@/lib/app-control";

const DEVICE_ID_KEY = "awadload.device-id.v1";
const SEEN_BROADCAST_IDS_KEY = "awadload.seen-broadcast-ids.v1";
const SEEN_REPLY_IDS_KEY = "awadload.seen-reply-ids.v1";

let cachedDeviceId = "";
let notificationHandlerConfigured = false;

function configureNotificationsOnce() {
  if (notificationHandlerConfigured || Platform.OS === "web") return;
  notificationHandlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
    if (Platform.OS === "android") {
      void Notifications.setNotificationChannelAsync("awwad-updates", {
        name: "رسائل وإشعارات التطبيق",
        importance: Notifications.AndroidImportance.HIGH,
        sound: "default",
      }).catch(() => undefined);
    }
  } catch {
    // Ignore on unsupported platforms
  }
}

function generateOpaqueDeviceId(): string {
  const randA = Math.random().toString(36).slice(2, 10);
  const randB = Math.random().toString(36).slice(2, 10);
  return `dev-${Date.now().toString(36)}-${randA}${randB}`;
}

/**
 * Returns a stable anonymous internal device ID (no name, no email, no login).
 */
export async function getOrCreateDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    const existing = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.trim().length >= 6) {
      cachedDeviceId = existing.trim();
      return cachedDeviceId;
    }
  } catch {
    // Fall through to generate new ID
  }
  const created = generateOpaqueDeviceId();
  cachedDeviceId = created;
  await AsyncStorage.setItem(DEVICE_ID_KEY, created).catch(() => undefined);
  return created;
}

/**
 * Registers this device silently on the backend using only its opaque internal ID.
 */
export async function registerAnonymousDevice(): Promise<string> {
  const deviceId = await getOrCreateDeviceId();
  const baseUrl = getControlApiBaseUrl();
  if (!baseUrl) return deviceId;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    await fetch(`${baseUrl}/api/devices/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deviceId,
        platform: Platform.OS,
        appVersion: "2.0.0",
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
  } catch {
    // Offline registration is retried on next open
  }
  return deviceId;
}

async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  configureNotificationsOnce();
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    const requested = await Notifications.requestPermissionsAsync();
    return requested.granted;
  } catch {
    return false;
  }
}

async function readIdSet(key: string): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === "string")) : new Set();
  } catch {
    return new Set();
  }
}

async function writeIdSet(key: string, set: Set<string>): Promise<void> {
  const arr = Array.from(set).slice(-80);
  await AsyncStorage.setItem(key, JSON.stringify(arr)).catch(() => undefined);
}

/**
 * Triggers a local notification once for each newly received general broadcast.
 */
export async function notifyForNewBroadcasts(
  broadcasts: Array<{ id: string; title: string; body: string }>,
): Promise<void> {
  if (Platform.OS === "web" || broadcasts.length === 0) return;
  const seen = await readIdSet(SEEN_BROADCAST_IDS_KEY);
  const fresh = broadcasts.filter((b) => !seen.has(b.id));
  if (fresh.length === 0) return;

  // On very first run with no prior seen records, notify only the newest broadcast
  const toNotify = seen.size === 0 ? fresh.slice(0, 1) : fresh.slice(0, 3);
  for (const item of broadcasts) seen.add(item.id);
  await writeIdSet(SEEN_BROADCAST_IDS_KEY, seen);

  const permitted = await ensureNotificationPermission();
  if (!permitted) return;

  for (const item of toNotify) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: item.title || "رسالة عامة من إدارة التطبيق",
        body: item.body,
        sound: "default",
      },
      trigger: null,
    }).catch(() => undefined);
  }
}

/**
 * Triggers a local notification once for each new reply from the Admin to this device.
 */
export async function notifyForNewAdminReplies(
  messages: Array<{ id: string; sender: "user" | "admin"; text: string }>,
): Promise<void> {
  if (Platform.OS === "web" || messages.length === 0) return;
  const adminMsgs = messages.filter((m) => m.sender === "admin");
  if (adminMsgs.length === 0) return;
  const seen = await readIdSet(SEEN_REPLY_IDS_KEY);
  const fresh = adminMsgs.filter((m) => !seen.has(m.id));
  if (fresh.length === 0) return;

  for (const m of adminMsgs) seen.add(m.id);
  await writeIdSet(SEEN_REPLY_IDS_KEY, seen);

  const permitted = await ensureNotificationPermission();
  if (!permitted) return;

  const latest = fresh[fresh.length - 1];
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "رد جديد من إدارة عواد تحميل",
      body: latest.text,
      sound: "default",
    },
    trigger: null,
  }).catch(() => undefined);
}
