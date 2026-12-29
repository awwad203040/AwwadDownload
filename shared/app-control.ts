import {
  DEFAULT_ACTIVATION_GATE_CONFIG,
  normalizeActivationGateConfig,
  type ActivationGateConfig,
} from "./activation-gate";
import {
  DEFAULT_VIDEO_DOWNLOAD_POLICY,
  normalizeVideoDownloadPolicy,
  type VideoDownloadPolicy,
} from "./video-policy";

export * from "./activation-gate";
export * from "./video-policy";

export type SupportedPlatformKey = "YouTube" | "TikTok" | "Instagram" | "Facebook" | "X";

export type AdFlashStyle = "pulse" | "neon" | "ticker" | "none";
export type AdOpenMode = "landing" | "direct";
export type AdContentType = "text" | "banner" | "image" | "video";
export type AdSubmissionStatus = "pending" | "approved" | "rejected";
export type AdApprovalStatus = "pending" | "approved";

export type AdBannerItem = {
  id: string;
  title: string;
  subtitle: string;
  ctaText: string;
  targetUrl: string;
  imageUrl: string;
  badgeText: string;
  accentColor: string;
  placement: "top" | "bottom";
  isActive: boolean;
  approvalStatus?: AdApprovalStatus;
  clicks: number;
  fullDescription: string;
  banners: string[];
  flashMediaUrl: string;
  flashStyle: AdFlashStyle;
  promoCode: string;
  advertiserName: string;
  contactPhone: string;
  openMode: AdOpenMode;
  adType?: AdContentType;
  durationDays?: number | null;
  startsAt?: string;
  expiresAt?: string;
};

export type BroadcastMessage = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
};

export type DeviceChatMessage = {
  id: string;
  sender: "user" | "admin";
  text: string;
  createdAt: string;
};

export type DeviceConversation = {
  deviceId: string;
  messages: DeviceChatMessage[];
  unreadByAdmin: number;
  unreadByUser: number;
  lastMessageAt: string;
  lastMessagePreview: string;
};

export type AdminDashboardStats = {
  totalDevices: number;
  activeDevices24h: number;
  visibleAds: number;
  pendingAds: number;
  unreadMessages: number;
};

export type AdSubmissionItem = {
  id: string;
  adType: AdContentType;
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
  status: AdSubmissionStatus;
  createdAt: string;
};

export type CustomShortcutItem = {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  icon: string;
  isActive: boolean;
};

export type AppControlConfig = {
  brandName: string;
  brandCaption: string;
  heroTitle: string;
  heroBadge: string;
  noticeEnabled: boolean;
  noticeText: string;
  showAdsBanner: boolean;
  showPlatformsAuth: boolean;
  showUtilityRow: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  enabledPlatforms: Record<SupportedPlatformKey, boolean>;
  videoPolicy: VideoDownloadPolicy;
  activationGate: ActivationGateConfig;
  ads: AdBannerItem[];
  customItems: CustomShortcutItem[];
  updatedAt: string;
};

export const AD_ACCENT_COLORS = [
  { label: "أخضر داكن", value: "#0F5C4E" },
  { label: "كحلي", value: "#1E3A8A" },
  { label: "بنفسجي", value: "#6D28D9" },
  { label: "ذهبي", value: "#B45309" },
  { label: "أحمر", value: "#991B1B" },
] as const;

export const AD_FLASH_STYLES: { label: string; value: AdFlashStyle }[] = [
  { label: "فلاش نبضي", value: "pulse" },
  { label: "نيون متوهج", value: "neon" },
  { label: "شريط متحرك", value: "ticker" },
  { label: "ثابت", value: "none" },
];

export const AD_CONTENT_TYPES: { label: string; value: AdContentType; icon: string }[] = [
  { label: "إعلان نصي", value: "text", icon: "text-box-outline" },
  { label: "بنر إعلاني", value: "banner", icon: "image-size-select-large" },
  { label: "صورة", value: "image", icon: "image-outline" },
  { label: "فيديو", value: "video", icon: "video-outline" },
];

export const AD_DURATION_PRESETS: { label: string; days: number }[] = [
  { label: "يوم", days: 1 },
  { label: "يومان", days: 2 },
  { label: "أسبوع", days: 7 },
  { label: "أسبوعان", days: 14 },
  { label: "شهر", days: 30 },
];

export const DEFAULT_ADVERTISER_WHATSAPP = "00201005352684";

export const DEFAULT_APP_CONTROL_CONFIG: AppControlConfig = {
  brandName: "عواد تحميل",
  brandCaption: "تحميل مباشر من جميع المنصات",
  heroTitle: "حمّل فيديوهاتك أو صوت MP3 بضغطة واحدة",
  heroBadge: "يعمل عبر «مشاركة» أو اللصق المباشر",
  noticeEnabled: false,
  noticeText: "",
  showAdsBanner: true,
  showPlatformsAuth: true,
  showUtilityRow: true,
  maintenanceMode: false,
  maintenanceMessage: "التطبيق قيد التحديث المؤقت، يرجى المحاولة بعد قليل.",
  enabledPlatforms: {
    YouTube: true,
    TikTok: true,
    Instagram: true,
    Facebook: true,
    X: true,
  },
  videoPolicy: DEFAULT_VIDEO_DOWNLOAD_POLICY,
  activationGate: DEFAULT_ACTIVATION_GATE_CONFIG,
  ads: [
    {
      id: "ad-default-promo",
      title: "أعلن هنا — متاجر ومؤسسات",
      subtitle: "للدعاية والإعلان واتساب: 00201005352684",
      ctaText: "عرض الإعلان",
      targetUrl: "",
      imageUrl: "",
      badgeText: "مساحة إعلانية",
      accentColor: "#0F5C4E",
      placement: "top",
      isActive: true,
      clicks: 0,
      fullDescription:
        "احجز مساحتك الإعلانية الآن للمتاجر والشركات والمؤسسات داخل تطبيق عواد تحميل.\n\n• ظهور مباشر في أعلى الواجهة الرئيسية أمام جميع المستخدمين يوميًا.\n• صفحة إعلانية خلفية متكاملة تدعم صور البنرات، الفلاش والفيديو الدعائي، وكوبونات الخصم.\n• للتواصل والحجز المباشر عبر واتساب: 00201005352684",
      banners: [],
      flashMediaUrl: "",
      flashStyle: "pulse",
      promoCode: "",
      advertiserName: "إدارة عواد تحميل للدعاية والإعلان",
      contactPhone: DEFAULT_ADVERTISER_WHATSAPP,
      openMode: "landing",
    },
  ],
  customItems: [],
  updatedAt: "2026-12-25T12:00:00.000Z",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = "", maxLen = 500): string {
  if (typeof value !== "string") return fallback;
  return value.trim().slice(0, maxLen);
}

export function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return "";
  } catch {
    return "";
  }
}

export function sanitizeAdMediaUri(raw: unknown): string {
  const httpUrl = sanitizeHttpUrl(raw);
  if (httpUrl) return httpUrl;
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  // Allow only app-sandboxed media copied by the admin picker (never arbitrary system paths)
  if (
    trimmed.startsWith("file://") &&
    trimmed.includes("/ad-media/") &&
    !trimmed.includes("..") &&
    trimmed.length <= 500
  ) {
    return trimmed;
  }
  return "";
}

function sanitizeFlashStyle(raw: unknown): AdFlashStyle {
  if (raw === "pulse" || raw === "neon" || raw === "ticker" || raw === "none") return raw;
  return "pulse";
}

function sanitizeOpenMode(raw: unknown): AdOpenMode {
  return raw === "direct" ? "direct" : "landing";
}

function sanitizeAdContentType(raw: unknown): AdContentType {
  if (raw === "text" || raw === "banner" || raw === "image" || raw === "video") return raw;
  return "banner";
}

export function clampDurationDays(raw: unknown, fallback = 7): number {
  const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number.parseInt(raw, 10) : NaN;
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(1, Math.min(365, Math.round(num)));
}

export function formatDurationDaysLabel(days: number | null | undefined): string {
  if (!days || !Number.isFinite(days) || days <= 0) return "دائم";
  const d = Math.round(days);
  if (d === 1) return "يوم واحد";
  if (d === 2) return "يومان";
  if (d === 7) return "أسبوع (7 أيام)";
  if (d === 14) return "أسبوعان (14 يومًا)";
  if (d === 30) return "شهر (30 يومًا)";
  if (d >= 3 && d <= 10) return `${d} أيام`;
  return `${d} يومًا`;
}

export function adContentTypeLabel(type: AdContentType | undefined): string {
  switch (type) {
    case "text": return "إعلان نصي";
    case "image": return "صورة";
    case "video": return "فيديو";
    default: return "بنر إعلاني";
  }
}

export function computeExpiresAtIso(durationDays: number | null | undefined, fromMs = Date.now()): string {
  if (!durationDays || !Number.isFinite(durationDays) || durationDays <= 0) return "";
  return new Date(fromMs + Math.round(durationDays) * 24 * 60 * 60 * 1000).toISOString();
}

export function isAdCurrentlyVisible(ad: AdBannerItem, nowMs = Date.now()): boolean {
  if (ad.approvalStatus === "pending") return false;
  if (!ad.isActive) return false;
  if (!ad.expiresAt) return true;
  const expiryMs = Date.parse(ad.expiresAt);
  if (!Number.isFinite(expiryMs)) return true;
  return expiryMs > nowMs;
}

export function remainingAdTimeLabel(expiresAt?: string, nowMs = Date.now()): string {
  if (!expiresAt) return "دائم";
  const expiryMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiryMs)) return "دائم";
  const diffMs = expiryMs - nowMs;
  if (diffMs <= 0) return "منتهي الصلاحية";
  const hours = Math.ceil(diffMs / (60 * 60 * 1000));
  if (hours < 24) return hours <= 1 ? "أقل من ساعة" : `متبقي ${hours} ساعة`;
  const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  if (days === 1) return "متبقي يوم";
  if (days === 2) return "متبقي يومان";
  if (days >= 3 && days <= 10) return `متبقي ${days} أيام`;
  return `متبقي ${days} يومًا`;
}

function sanitizeIsoString(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

function sanitizePhone(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[^0-9+\-\s()]/g, "").trim().slice(0, 32);
}

export function sanitizeAdBanner(raw: unknown, index = 0): AdBannerItem | null {
  if (!isRecord(raw)) return null;
  const title = asString(raw.title, "", 120);
  if (!title) return null;
  const id = asString(raw.id, `ad-${Date.now()}-${index}`, 64) || `ad-${index}`;
  const rawBanners = Array.isArray(raw.banners) ? raw.banners : [];
  const banners = Array.from(
    new Set(rawBanners.map((b) => sanitizeAdMediaUri(b)).filter(Boolean)),
  ).slice(0, 10);
  const imageUrl = sanitizeAdMediaUri(raw.imageUrl) || banners[0] || "";
  const durationDays =
    typeof raw.durationDays === "number" && Number.isFinite(raw.durationDays) && raw.durationDays > 0
      ? Math.max(1, Math.min(365, Math.round(raw.durationDays)))
      : null;
  const startsAt = sanitizeIsoString(raw.startsAt);
  const expiresAt = sanitizeIsoString(raw.expiresAt);
  const adType = raw.adType ? sanitizeAdContentType(raw.adType) : undefined;
  const approvalStatus: AdApprovalStatus = raw.approvalStatus === "pending" ? "pending" : "approved";
  return {
    id,
    title,
    subtitle: asString(raw.subtitle, "", 180),
    ctaText: asString(raw.ctaText, "عرض الإعلان", 40) || "عرض الإعلان",
    targetUrl: sanitizeHttpUrl(raw.targetUrl),
    imageUrl,
    badgeText: asString(raw.badgeText, "إعلان", 32) || "إعلان",
    accentColor: /^#[0-9A-Fa-f]{6}$/.test(String(raw.accentColor || ""))
      ? String(raw.accentColor)
      : "#0F5C4E",
    placement: raw.placement === "bottom" ? "bottom" : "top",
    isActive: approvalStatus === "pending" ? false : raw.isActive !== false,
    approvalStatus,
    clicks: typeof raw.clicks === "number" && Number.isFinite(raw.clicks) && raw.clicks >= 0
      ? Math.floor(raw.clicks)
      : 0,
    fullDescription: asString(raw.fullDescription, "", 2000),
    banners,
    flashMediaUrl: sanitizeAdMediaUri(raw.flashMediaUrl),
    flashStyle: sanitizeFlashStyle(raw.flashStyle),
    promoCode: asString(raw.promoCode, "", 40),
    advertiserName: asString(raw.advertiserName, "", 80),
    contactPhone: sanitizePhone(raw.contactPhone),
    openMode: sanitizeOpenMode(raw.openMode),
    ...(adType ? { adType } : {}),
    ...(durationDays ? { durationDays } : {}),
    ...(startsAt ? { startsAt } : {}),
    ...(expiresAt ? { expiresAt } : {}),
  };
}

export function sanitizeAdSubmission(raw: unknown): AdSubmissionItem | null {
  if (!isRecord(raw)) return null;
  const title = asString(raw.title, "", 120);
  if (!title) return null;
  const id = asString(raw.id, "", 64).replace(/[^a-zA-Z0-9_-]/g, "") || `req-${Date.now().toString(36)}`;
  const rawBanners = Array.isArray(raw.banners) ? raw.banners : [];
  const banners = Array.from(
    new Set(rawBanners.map((b) => sanitizeHttpUrl(b)).filter(Boolean)),
  ).slice(0, 6);
  const flashMediaUrl = sanitizeHttpUrl(raw.flashMediaUrl);
  const status: AdSubmissionStatus =
    raw.status === "approved" || raw.status === "rejected" ? raw.status : "pending";
  return {
    id,
    adType: sanitizeAdContentType(raw.adType),
    title,
    subtitle: asString(raw.subtitle, "", 180),
    fullDescription: asString(raw.fullDescription, "", 2000),
    advertiserName: asString(raw.advertiserName, "", 80),
    contactPhone: sanitizePhone(raw.contactPhone),
    targetUrl: sanitizeHttpUrl(raw.targetUrl),
    promoCode: asString(raw.promoCode, "", 40),
    accentColor: /^#[0-9A-Fa-f]{6}$/.test(String(raw.accentColor || ""))
      ? String(raw.accentColor)
      : "#0F5C4E",
    banners,
    flashMediaUrl,
    requestedDays: clampDurationDays(raw.requestedDays, 7),
    status,
    createdAt: sanitizeIsoString(raw.createdAt) || new Date().toISOString(),
  };
}

export function buildWhatsAppSubmissionMessage(sub: Pick<
  AdSubmissionItem,
  "id" | "adType" | "title" | "advertiserName" | "contactPhone" | "requestedDays" | "targetUrl"
>): string {
  const lines = [
    "مرحبًا إدارة تطبيق عواد تحميل، أرغب في الموافقة على نشر إعلاني:",
    `• رقم الطلب: ${sub.id}`,
    `• نوع الإعلان: ${adContentTypeLabel(sub.adType)}`,
    `• العنوان: ${sub.title}`,
    sub.advertiserName ? `• المعلن: ${sub.advertiserName}` : "",
    sub.contactPhone ? `• رقم التواصل: ${sub.contactPhone}` : "",
    `• المدة المطلوبة: ${formatDurationDaysLabel(sub.requestedDays)}`,
    sub.targetUrl ? `• الرابط: ${sub.targetUrl}` : "",
    "بانتظار مراجعتكم وموافقتكم لتفعيل الإعلان.",
  ].filter(Boolean);
  return lines.join("\n");
}

export function sanitizeCustomShortcut(raw: unknown, index = 0): CustomShortcutItem | null {
  if (!isRecord(raw)) return null;
  const title = asString(raw.title, "", 100);
  if (!title) return null;
  const id = asString(raw.id, `item-${Date.now()}-${index}`, 64) || `item-${index}`;
  return {
    id,
    title,
    subtitle: asString(raw.subtitle, "", 160),
    url: sanitizeHttpUrl(raw.url),
    icon: asString(raw.icon, "star-outline", 40) || "star-outline",
    isActive: raw.isActive !== false,
  };
}

export function normalizeWhatsAppDigits(phone: string): string {
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.startsWith("00")) return digits.slice(2);
  return digits;
}

export function cleanWhatsAppDisplayPhone(phone: string): string {
  const trimmed = phone.trim();
  if (!trimmed) return "";
  if (trimmed === "002-01005352684") return DEFAULT_ADVERTISER_WHATSAPP;
  if (/^[+\d][\d\s-]{5,}$/.test(trimmed)) {
    return trimmed.replace(/[\s-]+/g, "");
  }
  return trimmed;
}

export function replaceLegacyWhatsAppText(text: string): string {
  if (!text) return "";
  return text.replace(/002-01005352684/g, DEFAULT_ADVERTISER_WHATSAPP);
}

export function normalizeAppControlConfig(raw: unknown): AppControlConfig {
  if (!isRecord(raw)) return { ...DEFAULT_APP_CONTROL_CONFIG };
  const rawPlatforms = isRecord(raw.enabledPlatforms) ? raw.enabledPlatforms : {};
  const rawAds = Array.isArray(raw.ads) ? raw.ads : DEFAULT_APP_CONTROL_CONFIG.ads;
  let ads = rawAds
    .map((item, idx) => sanitizeAdBanner(item, idx))
    .filter((item): item is AdBannerItem => item !== null);
  const rawUpdatedAt = asString(raw.updatedAt, "", 64);
  if (
    rawUpdatedAt === "2026-12-25T00:00:00.000Z" &&
    ads.length === 1 &&
    ads[0]?.id === "ad-default-promo" &&
    !ads[0].contactPhone
  ) {
    ads = [
      {
        ...DEFAULT_APP_CONTROL_CONFIG.ads[0],
        clicks: ads[0].clicks,
      },
    ];
  }

  ads = ads.map((ad) => ({
    ...ad,
    subtitle: replaceLegacyWhatsAppText(ad.subtitle),
    fullDescription: replaceLegacyWhatsAppText(ad.fullDescription),
    contactPhone: cleanWhatsAppDisplayPhone(ad.contactPhone),
  }));
  const rawItems = Array.isArray(raw.customItems) ? raw.customItems : [];
  const customItems = rawItems
    .map((item, idx) => sanitizeCustomShortcut(item, idx))
    .filter((item): item is CustomShortcutItem => item !== null);

  return {
    brandName: asString(raw.brandName, DEFAULT_APP_CONTROL_CONFIG.brandName, 60) || DEFAULT_APP_CONTROL_CONFIG.brandName,
    brandCaption: asString(raw.brandCaption, DEFAULT_APP_CONTROL_CONFIG.brandCaption, 100) || DEFAULT_APP_CONTROL_CONFIG.brandCaption,
    heroTitle: asString(raw.heroTitle, DEFAULT_APP_CONTROL_CONFIG.heroTitle, 120) || DEFAULT_APP_CONTROL_CONFIG.heroTitle,
    heroBadge: asString(raw.heroBadge, DEFAULT_APP_CONTROL_CONFIG.heroBadge, 100) || DEFAULT_APP_CONTROL_CONFIG.heroBadge,
    noticeEnabled: Boolean(raw.noticeEnabled),
    noticeText: asString(raw.noticeText, "", 240),
    showAdsBanner: raw.showAdsBanner !== false,
    showPlatformsAuth: raw.showPlatformsAuth !== false,
    showUtilityRow: raw.showUtilityRow !== false,
    maintenanceMode: Boolean(raw.maintenanceMode),
    maintenanceMessage:
      asString(raw.maintenanceMessage, DEFAULT_APP_CONTROL_CONFIG.maintenanceMessage, 240) ||
      DEFAULT_APP_CONTROL_CONFIG.maintenanceMessage,
    enabledPlatforms: {
      YouTube: rawPlatforms.YouTube !== false,
      TikTok: rawPlatforms.TikTok !== false,
      Instagram: rawPlatforms.Instagram !== false,
      Facebook: rawPlatforms.Facebook !== false,
      X: rawPlatforms.X !== false,
    },
    videoPolicy: normalizeVideoDownloadPolicy(raw.videoPolicy),
    activationGate: normalizeActivationGateConfig(raw.activationGate),
    ads,
    customItems,
    updatedAt: rawUpdatedAt || new Date().toISOString(),
  };
}

export function isVideoMediaUrl(uri: string): boolean {
  const clean = uri.split("?")[0]?.split("#")[0]?.toLowerCase() || "";
  return /\.(mp4|mov|m4v|webm|m3u8|3gp|mkv)$/i.test(clean);
}

/**
 * Given a 3x-repeated carousel list of `count` unique ads (`[0 .. 3*count - 1]`),
 * snaps any index outside the middle band `[count .. 2*count - 1]` back into it
 * so continuous swiping or left-to-right gliding never hits a boundary.
 */
export function recenterInfiniteCarouselSlot(slot: number, count: number): number {
  if (count <= 1) return 0;
  const active = ((slot % count) + count) % count;
  return count + active;
}

/**
 * Steps one slot down in an LTR horizontal ScrollView, which physically glides
 * ads from left to right across the viewport (`x` decreases -> cards enter from left).
 */
export function stepCarouselLeftToRight(slot: number, count: number): number {
  if (count <= 1) return 0;
  if (slot - 1 >= 0) return slot - 1;
  return count * 2 - 1;
}

/**
 * Steps one slot up in an LTR horizontal ScrollView (swipe right-to-left).
 */
export function stepCarouselRightToLeft(slot: number, count: number): number {
  if (count <= 1) return 0;
  if (slot + 1 < count * 3) return slot + 1;
  return count;
}

export function carouselActiveAdIndex(slot: number, count: number): number {
  if (count <= 1) return 0;
  return ((slot % count) + count) % count;
}
