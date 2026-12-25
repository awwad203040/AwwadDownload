export type SupportedPlatformKey = "YouTube" | "TikTok" | "Instagram" | "Facebook" | "X";

export type AdFlashStyle = "pulse" | "neon" | "ticker" | "none";
export type AdOpenMode = "landing" | "direct";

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
  fullDescription: string;
  banners: string[];
  flashMediaUrl: string;
  flashStyle: AdFlashStyle;
  promoCode: string;
  advertiserName: string;
  contactPhone: string;
  openMode: AdOpenMode;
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

export const AD_FLASH_STYLES: { label: string; value: AdFlashStyle }[] = [
  { label: "فلاش نبضي", value: "pulse" },
  { label: "نيون متوهج", value: "neon" },
  { label: "شريط متحرك", value: "ticker" },
  { label: "ثابت", value: "none" },
];

export const DEFAULT_ADVERTISER_WHATSAPP = "002-01005352684";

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
      title: "أعلن هنا — متاجر ومؤسسات",
      subtitle: "للدعاية والإعلان واتساب: 002-01005352684",
      ctaText: "عرض الإعلان",
      targetUrl: "",
      imageUrl: "",
      badgeText: "مساحة إعلانية",
      accentColor: "#0F5C4E",
      placement: "top",
      isActive: true,
      clicks: 0,
      fullDescription:
        "احجز مساحتك الإعلانية الآن للمتاجر والشركات والمؤسسات داخل تطبيق عواد تحميل.\n\n• ظهور مباشر في أعلى الواجهة الرئيسية أمام جميع المستخدمين يوميًا.\n• صفحة إعلانية خلفية متكاملة تدعم صور البنرات، الفلاش والفيديو الدعائي، وكوبونات الخصم.\n• للتواصل والحجز المباشر عبر واتساب: 002-01005352684",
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
    isActive: raw.isActive !== false,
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

export function normalizeWhatsAppDigits(phone: string): string {
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.startsWith("00")) return digits.slice(2);
  return digits;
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
    updatedAt: rawUpdatedAt || new Date().toISOString(),
  };
}
