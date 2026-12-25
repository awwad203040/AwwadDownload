export type SupportedPlatformKey = "YouTube" | "TikTok" | "Instagram" | "Facebook" | "X";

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
  clicks: number;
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
  ads: [
    {
      id: "ad-default-promo",
      title: "أعلن هنا في واجهة عواد تحميل",
      subtitle: "مساحة إعلانية مميزة للوصول إلى المستخدمين يوميًا",
      ctaText: "تفاصيل الإعلان",
      targetUrl: "",
      imageUrl: "",
      badgeText: "مساحة إعلانية",
      accentColor: "#0F5C4E",
      placement: "top",
      isActive: true,
      clicks: 0,
    },
  ],
  customItems: [],
  updatedAt: "2026-12-25T00:00:00.000Z",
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

export function sanitizeAdBanner(raw: unknown, index = 0): AdBannerItem | null {
  if (!isRecord(raw)) return null;
  const title = asString(raw.title, "", 120);
  if (!title) return null;
  const id = asString(raw.id, `ad-${Date.now()}-${index}`, 64) || `ad-${index}`;
  return {
    id,
    title,
    subtitle: asString(raw.subtitle, "", 180),
    ctaText: asString(raw.ctaText, "فتح", 40) || "فتح",
    targetUrl: sanitizeHttpUrl(raw.targetUrl),
    imageUrl: sanitizeHttpUrl(raw.imageUrl),
    badgeText: asString(raw.badgeText, "إعلان", 32) || "إعلان",
    accentColor: /^#[0-9A-Fa-f]{6}$/.test(String(raw.accentColor || ""))
      ? String(raw.accentColor)
      : "#0F5C4E",
    placement: raw.placement === "bottom" ? "bottom" : "top",
    isActive: raw.isActive !== false,
    clicks: typeof raw.clicks === "number" && Number.isFinite(raw.clicks) && raw.clicks >= 0
      ? Math.floor(raw.clicks)
      : 0,
  };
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

export function normalizeAppControlConfig(raw: unknown): AppControlConfig {
  if (!isRecord(raw)) return { ...DEFAULT_APP_CONTROL_CONFIG };
  const rawPlatforms = isRecord(raw.enabledPlatforms) ? raw.enabledPlatforms : {};
  const rawAds = Array.isArray(raw.ads) ? raw.ads : DEFAULT_APP_CONTROL_CONFIG.ads;
  const ads = rawAds
    .map((item, idx) => sanitizeAdBanner(item, idx))
    .filter((item): item is AdBannerItem => item !== null);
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
    ads,
    customItems,
    updatedAt: asString(raw.updatedAt, new Date().toISOString(), 64) || new Date().toISOString(),
  };
}
