/**
 * Admin-configurable Video Download Policy engine.
 *
 * Allows the administrator to allow or disallow specific video types across
 * both the Android mobile app and Windows desktop app in real time:
 * - Content categories (religious, educational, news, sports, comedy, gaming, music, movies, shorts, live)
 * - Mode: "blocklist" (allow all except blocked types/keywords) or "allowlist" (only allow selected types/keywords)
 * - Media formats (video MP4 / audio MP3)
 * - Optional maximum video duration in minutes
 * - Custom blocked & allowed keywords (Arabic & English, normalized whole-word matching)
 *
 * IMPORTANT: Core Islamic & cultural content safety (`checkContentSafety`) ALWAYS runs
 * independently and before this policy, and can never be bypassed by any policy setting.
 */

import { normalizeTextForSafety } from "./content-safety";

export type VideoCategoryKey =
  | "religious"
  | "educational"
  | "news"
  | "sports"
  | "comedy"
  | "gaming"
  | "music"
  | "movies"
  | "shorts"
  | "live";

export type VideoPolicyMode = "blocklist" | "allowlist";

export type VideoCategoryMeta = {
  key: VideoCategoryKey;
  label: string;
  description: string;
  icon: string;
};

export const VIDEO_CATEGORY_CATALOG: VideoCategoryMeta[] = [
  {
    key: "religious",
    label: "ديني وإسلامي وقرآن",
    description: "تلاوات القرآن، الخطب، المحاضرات والدروس الدينية",
    icon: "book-open-variant",
  },
  {
    key: "educational",
    label: "تعليمي وشروحات",
    description: "دروس، كورسات، برمجة، شرح برامج ومهارات",
    icon: "school-outline",
  },
  {
    key: "news",
    label: "أخبار ووثائقيات",
    description: "نشرات إخبارية، تقارير، وبرامج وثائقية",
    icon: "newspaper-variant-outline",
  },
  {
    key: "sports",
    label: "رياضة ومباريات",
    description: "كرة قدم، أهداف، ملخصات ومباريات رياضية",
    icon: "soccer",
  },
  {
    key: "comedy",
    label: "ترفيه وكوميديا ومنوعات",
    description: "مقالب، كوميديا، تحديات وفلوقات ترفيهية",
    icon: "emoticon-happy-outline",
  },
  {
    key: "gaming",
    label: "ألعاب إلكترونية",
    description: "ببجي، فورتنايت، ماينكرافت، فيفا ومقاطع الألعاب",
    icon: "gamepad-variant-outline",
  },
  {
    key: "music",
    label: "أغاني وموسيقى وكليبات",
    description: "أغاني، مهرجانات، ريمكسات ومقاطع موسيقية",
    icon: "music-note-outline",
  },
  {
    key: "movies",
    label: "أفلام ومسلسلات ودراما",
    description: "أفلام، حلقات مسلسلات، مشاهد درامية وتريلر",
    icon: "movie-open-outline",
  },
  {
    key: "shorts",
    label: "مقاطع قصيرة (Shorts / Reels)",
    description: "فيديوهات يوتيوب شورتس وريلز إنستجرام وفيسبوك",
    icon: "cellphone-play",
  },
  {
    key: "live",
    label: "بث مباشر (Live)",
    description: "البثوث المباشرة من المنصات المختلفة",
    icon: "broadcast",
  },
];

export const VIDEO_CATEGORY_KEYS: VideoCategoryKey[] = VIDEO_CATEGORY_CATALOG.map((c) => c.key);

export const DEFAULT_POLICY_BLOCK_MESSAGE =
  "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا حسب إعدادات إدارة التطبيق.";

export type VideoDownloadPolicy = {
  enabled: boolean;
  mode: VideoPolicyMode;
  allowVideo: boolean;
  allowAudio: boolean;
  maxDurationMinutes: number;
  categories: Record<VideoCategoryKey, boolean>;
  blockedKeywords: string[];
  allowedKeywords: string[];
  customBlockMessage: string;
};

export const DEFAULT_VIDEO_DOWNLOAD_POLICY: VideoDownloadPolicy = {
  enabled: true,
  mode: "blocklist",
  allowVideo: true,
  allowAudio: true,
  maxDurationMinutes: 0,
  categories: {
    religious: true,
    educational: true,
    news: true,
    sports: true,
    comedy: true,
    gaming: true,
    music: true,
    movies: true,
    shorts: true,
    live: true,
  },
  blockedKeywords: [],
  allowedKeywords: [],
  customBlockMessage: DEFAULT_POLICY_BLOCK_MESSAGE,
};

export type VideoPolicyInput = {
  url?: string;
  resolvedUrl?: string;
  title?: string;
  description?: string;
  uploader?: string;
  filename?: string;
  shareText?: string;
  duration?: number | null;
  isLive?: boolean | null;
  requestedFormat?: "video" | "audio";
  stage?: "url_only" | "full";
};

export type VideoPolicyResult = {
  allowed: boolean;
  reason?: string;
  policyType?: "category_blocked" | "keyword_blocked" | "not_in_allowlist" | "format_blocked" | "duration_blocked";
  matchedCategory?: VideoCategoryKey;
  matchedCategoryLabel?: string;
  matchedKeyword?: string;
  detectedCategories: VideoCategoryKey[];
};

export class VideoPolicyBlockedError extends Error {
  readonly policyBlocked = true;
  readonly policyType?: VideoPolicyResult["policyType"];
  readonly matchedCategory?: VideoCategoryKey;
  readonly matchedCategoryLabel?: string;

  constructor(
    message = DEFAULT_POLICY_BLOCK_MESSAGE,
    details?: Pick<VideoPolicyResult, "policyType" | "matchedCategory" | "matchedCategoryLabel">,
  ) {
    super(message);
    this.name = "VideoPolicyBlockedError";
    this.policyType = details?.policyType;
    this.matchedCategory = details?.matchedCategory;
    this.matchedCategoryLabel = details?.matchedCategoryLabel;
  }
}

export function isVideoPolicyBlockedError(error: unknown): error is VideoPolicyBlockedError {
  if (error instanceof VideoPolicyBlockedError) return true;
  if (
    typeof error === "object" &&
    error !== null &&
    "policyBlocked" in error &&
    (error as { policyBlocked?: unknown }).policyBlocked === true
  ) {
    return true;
  }
  return false;
}

export function getCategoryLabel(key: VideoCategoryKey): string {
  return VIDEO_CATEGORY_CATALOG.find((c) => c.key === key)?.label || key;
}

export function parseKeywordsInput(raw: unknown): string[] {
  const list: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string") {
        list.push(...item.split(/[,،;\r\n]+/));
      }
    }
  } else if (typeof raw === "string") {
    list.push(...raw.split(/[,،;\r\n]+/));
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const rawItem of list) {
    const trimmed = rawItem.trim().slice(0, 60);
    if (!trimmed) continue;
    const normKey = normalizeTextForSafety(trimmed).toLowerCase();
    if (!normKey || seen.has(normKey)) continue;
    seen.add(normKey);
    cleaned.push(trimmed);
    if (cleaned.length >= 60) break;
  }
  return cleaned;
}

export function normalizeVideoDownloadPolicy(raw: unknown): VideoDownloadPolicy {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      ...DEFAULT_VIDEO_DOWNLOAD_POLICY,
      categories: { ...DEFAULT_VIDEO_DOWNLOAD_POLICY.categories },
      blockedKeywords: [],
      allowedKeywords: [],
    };
  }
  const rec = raw as Record<string, unknown>;
  const rawCats =
    typeof rec.categories === "object" && rec.categories !== null && !Array.isArray(rec.categories)
      ? (rec.categories as Record<string, unknown>)
      : {};

  const categories = {} as Record<VideoCategoryKey, boolean>;
  for (const key of VIDEO_CATEGORY_KEYS) {
    categories[key] = rawCats[key] !== false;
  }

  const rawMaxDur =
    typeof rec.maxDurationMinutes === "number"
      ? rec.maxDurationMinutes
      : typeof rec.maxDurationMinutes === "string"
        ? Number.parseInt(rec.maxDurationMinutes, 10)
        : 0;
  const maxDurationMinutes =
    Number.isFinite(rawMaxDur) && rawMaxDur > 0 ? Math.min(1440, Math.round(rawMaxDur)) : 0;

  const customBlockMessage =
    typeof rec.customBlockMessage === "string" && rec.customBlockMessage.trim()
      ? rec.customBlockMessage.trim().slice(0, 240)
      : DEFAULT_POLICY_BLOCK_MESSAGE;

  return {
    enabled: rec.enabled !== false,
    mode: rec.mode === "allowlist" ? "allowlist" : "blocklist",
    allowVideo: rec.allowVideo !== false,
    allowAudio: rec.allowAudio !== false,
    maxDurationMinutes,
    categories,
    blockedKeywords: parseKeywordsInput(rec.blockedKeywords),
    allowedKeywords: parseKeywordsInput(rec.allowedKeywords),
    customBlockMessage,
  };
}

// Whole-word Arabic boundary helpers (applied after normalizeTextForSafety)
const AR_PRE = "(?:^|[^\\u0621-\\u064A])";
const AR_SUF = "(?:$|[^\\u0621-\\u064A])";
const AR_CLITIC = "(?:ال|و|ب|ل|ك|ف|وال|بال|كال|فال|لل)?";

function arWord(pattern: string): RegExp {
  return new RegExp(`${AR_PRE}${AR_CLITIC}(?:${pattern})${AR_SUF}`, "u");
}

function arPhrase(pattern: string): RegExp {
  return new RegExp(`${AR_PRE}(?:${pattern})${AR_SUF}`, "u");
}

const CATEGORY_PATTERNS: Record<Exclude<VideoCategoryKey, "shorts" | "live">, RegExp[]> = {
  religious: [
    arWord("قران|سوره|تلاوه|الشيخ|شيخ|خطبه|موعظه|حديث|نبوي|اسلامي|اسلاميه|ديني|دينيه|فتوي|تفسير|فقه|سيره|دعاء|ادعيه|اذكار|تجويد|صلاه|زكاه|صيام|حج|رمضان|مسجد|انشوده|اناشيد|مصحف"),
    /\b(?:quran|quraan|surah|recitation|islamic|islam|sheikh|khutbah|hadith|tafsir|dua|nasheed|ramadan|mosque|sermon|lecture)\b/i,
  ],
  educational: [
    arWord("شرح|شروحات|درس|دروس|تعليم|تعليمي|تعليميه|كورس|كورسات|دوره|دورات|تدريب|محاضره|محاضرات|برمجه|رياضيات|فيزياء|كيمياء|احياء|انجليزي|نحو|جامعه|ثانويه|منهج|امتحان|مراجعه|تاسيس|مبتدئين|اكسل|فوتوشوب|بايثون"),
    arPhrase("(?:كيف|كيفيه|طريقه)\\s+(?:عمل|انشاء|تصميم|تثبيت|تشغيل|تعلم|حل)"),
    /\b(?:tutorial|tutorials|course|courses|lesson|lessons|education|educational|learn|learning|programming|coding|python|javascript|math|physics|chemistry|biology|how\s+to|guide|lecture|bootcamp|explained|study)\b/i,
  ],
  news: [
    arWord("اخبار|عاجل|نشره|تقرير|تقارير|وثائقي|وثائقيه|الجزيره|العربيه|الحدث|سكاي\\s+نيوز|سياسه|اقتصاد|مؤتمر\\s+صحفي|تحليل\\s+سياسي|بث\\s+اخباري"),
    /\b(?:news|breaking\s+news|documentary|report|journalism|bbc\s+news|cnn|aljazeera|politics|economy|headline|headlines)\b/i,
  ],
  sports: [
    arWord("مباراه|مباريات|اهداف|ملخص\\s+مباراه|كره\\s+القدم|دوري|كاس\\s+العالم|الاهلي|الزمالك|الهلال|النصر|الاتحاد|ريال\\s+مدريد|برشلونه|ليفربول|رياضه|رياضي|رياضيه|تنس|سله|ملاكمه|مصاره|بطوله|ركله\\s+جزاء|ضربه\\s+جزاء"),
    /\b(?:football|soccer|match|goals|highlights|fifa|uefa|champions\s+league|premier\s+league|nba|basketball|tennis|boxing|ufc|sports|sport|workout|gym|fitness)\b/i,
  ],
  comedy: [
    arWord("كوميديا|كوميدي|مضحك|مضحكه|ضحك|مقلب|مقالب|نكت|نكته|سكتش|تحشيش|طرائف|تحدي|تحديات|فلوق|فلوغ|ترفيه|ترفيهي|منوعات|مسرحيه|ستاند\\s+اب"),
    /\b(?:comedy|funny|prank|pranks|humor|humour|laugh|laughs|memes?|sketch|standup|vlog|vlogs|challenge|entertainment|parody)\b/i,
  ],
  gaming: [
    arWord("ببجي|فورتنايت|ماينكرافت|فري\\s+فاير|فيفا|بيس|جي\\s+تي\\s+اي|قراند|روبلوكس|فالورانت|كول\\s+اوف\\s+ديوتي|جيمينج|قيمنق|العاب|لعبه|تختيم|بث\\s+لعبه"),
    /\b(?:gaming|gameplay|gamer|pubg|fortnite|minecraft|free\s+fire|roblox|valorant|gta|call\s+of\s+duty|warzone|esports|playstation|xbox|nintendo|walkthrough|speedrun|let'?s\s+play)\b/i,
  ],
  music: [
    arWord("اغنيه|اغاني|موسيقي|موسيقى|مهرجان|مهرجانات|كليب|فيديو\\s+كليب|ريمكس|ريميكس|طرب|مطرب|مطربه|مغني|مغنيه|البوم|الحان|توزيع\\s+موسيقي|شيله|شيلات|راب|هيب\\s+هوب|غناء|دبكه|عود|بيانو|جيتار"),
    /\b(?:song|songs|music|music\s+video|official\s+video|official\s+audio|lyric\s+video|lyrics|remix|dj|rap|hip\s+hop|pop\s+song|album|concert|karaoke|instrumental|beat|beats|trap|edm|soundtrack)\b/i,
  ],
  movies: [
    arWord("فيلم|افلام|مسلسل|مسلسلات|حلقه|الحلقه|دراما|سينما|تريلر|اعلان\\s+فيلم|مشهد\\s+من\\s+مسلسل|مشهد\\s+من\\s+فيلم|انمي|انيمي|كرتون|مدبلج|مترجم"),
    /\b(?:movie|movies|film|films|series|episode|episodes|trailer|official\s+trailer|cinema|drama|sitcom|anime|cartoon|netflix|teaser|scene)\b/i,
  ],
};

function matchesKeywordExact(normalizedText: string, collapsedText: string, keyword: string): boolean {
  const normKw = normalizeTextForSafety(keyword, false).toLowerCase();
  if (!normKw) return false;
  const escaped = normKw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const isArabic = /[\u0621-\u064A]/.test(normKw);
  const re = isArabic
    ? new RegExp(`${AR_PRE}${AR_CLITIC}${escaped}${AR_SUF}`, "u")
    : new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");

  if (re.test(normalizedText)) return true;
  if (collapsedText !== normalizedText && re.test(collapsedText)) return true;
  return false;
}

export function detectVideoCategories(input: VideoPolicyInput): VideoCategoryKey[] {
  const found = new Set<VideoCategoryKey>();
  const urlCombined = `${input.url || ""} ${input.resolvedUrl || ""}`.toLowerCase();

  // Structural URL / metadata signals for Shorts & Live
  if (
    /\/shorts\/|\/reels?\/|\/clip\//i.test(urlCombined) ||
    (urlCombined.includes("tiktok.com") && (typeof input.duration !== "number" || input.duration <= 95))
  ) {
    found.add("shorts");
  }
  if (
    input.isLive === true ||
    /\/live(?:\/|\?|$)|twitch\.tv\/|kick\.com\//i.test(urlCombined)
  ) {
    found.add("live");
  }

  const rawText = [
    input.title || "",
    input.description || "",
    input.uploader || "",
    input.filename || "",
    input.shareText || "",
    input.url || "",
    input.resolvedUrl || "",
  ].join(" ");

  const norm = normalizeTextForSafety(rawText, false).toLowerCase();
  const collapsed = normalizeTextForSafety(rawText, true).toLowerCase();

  // Text signals for Shorts & Live
  if (
    arWord("شورتس|ريلز|مقطع\\s+قصير|فيديو\\s+قصير").test(norm) ||
    /\b(?:shorts|reels|tiktok)\b/i.test(norm)
  ) {
    found.add("shorts");
  }
  if (
    arPhrase("بث\\s+مباشر|لايف\\s+مباشر").test(norm) ||
    arWord("لايف").test(norm) ||
    /\b(?:livestream|live\s+stream|live\s+now)\b/i.test(norm)
  ) {
    found.add("live");
  }

  for (const [cat, patterns] of Object.entries(CATEGORY_PATTERNS) as Array<
    [Exclude<VideoCategoryKey, "shorts" | "live">, RegExp[]]
  >) {
    for (const re of patterns) {
      if (re.test(norm) || (collapsed !== norm && re.test(collapsed))) {
        found.add(cat);
        break;
      }
    }
  }

  return Array.from(found);
}

export function evaluateVideoPolicy(
  input: VideoPolicyInput,
  rawPolicy?: VideoDownloadPolicy | null,
): VideoPolicyResult {
  const policy = normalizeVideoDownloadPolicy(rawPolicy);
  const detectedCategories = detectVideoCategories(input);

  if (!policy.enabled) {
    return { allowed: true, detectedCategories };
  }

  // 1. Format restriction (video vs audio)
  if (input.requestedFormat === "video" && !policy.allowVideo) {
    return {
      allowed: false,
      policyType: "format_blocked",
      detectedCategories,
      reason: policy.allowAudio
        ? "تم إيقاف تحميل الفيديو من إدارة التطبيق. يمكنك تحميل الصوت (MP3) فقط حاليًا."
        : "تم إيقاف التحميل مؤقتًا من إدارة التطبيق.",
    };
  }
  if (input.requestedFormat === "audio" && !policy.allowAudio) {
    return {
      allowed: false,
      policyType: "format_blocked",
      detectedCategories,
      reason: policy.allowVideo
        ? "تم إيقاف تحميل الصوت (MP3) من إدارة التطبيق. يمكنك تحميل الفيديو فقط حاليًا."
        : "تم إيقاف التحميل مؤقتًا من إدارة التطبيق.",
    };
  }

  // 2. Maximum duration limit
  if (
    policy.maxDurationMinutes > 0 &&
    typeof input.duration === "number" &&
    Number.isFinite(input.duration) &&
    input.duration > policy.maxDurationMinutes * 60
  ) {
    return {
      allowed: false,
      policyType: "duration_blocked",
      detectedCategories,
      reason: `مدة هذا الفيديو تتجاوز الحد الأقصى المسموح به (${policy.maxDurationMinutes} دقيقة) حسب إعدادات إدارة التطبيق.`,
    };
  }

  const combinedText = [
    input.title || "",
    input.description || "",
    input.uploader || "",
    input.filename || "",
    input.shareText || "",
    input.url || "",
    input.resolvedUrl || "",
  ].join(" ");
  const norm = normalizeTextForSafety(combinedText, false).toLowerCase();
  const collapsed = normalizeTextForSafety(combinedText, true).toLowerCase();

  // 3. Explicit custom blocked keywords always take priority
  for (const kw of policy.blockedKeywords) {
    if (matchesKeywordExact(norm, collapsed, kw)) {
      return {
        allowed: false,
        policyType: "keyword_blocked",
        matchedKeyword: kw,
        detectedCategories,
        reason: `${policy.customBlockMessage} (تم منعه بسبب الكلمة المحظورة: «${kw}»).`,
      };
    }
  }

  // 4. Explicit custom allowed keywords (can allow a video in allowlist mode or exempt from a blocked category)
  const matchedAllowedKeyword = policy.allowedKeywords.find((kw) => matchesKeywordExact(norm, collapsed, kw));

  if (policy.mode === "blocklist") {
    if (!matchedAllowedKeyword) {
      const blockedCat = detectedCategories.find((cat) => policy.categories[cat] === false);
      if (blockedCat) {
        const label = getCategoryLabel(blockedCat);
        return {
          allowed: false,
          policyType: "category_blocked",
          matchedCategory: blockedCat,
          matchedCategoryLabel: label,
          detectedCategories,
          reason: `${policy.customBlockMessage} (النوع غير المسموح: ${label}).`,
        };
      }
    }
    return { allowed: true, detectedCategories };
  }

  // 5. "allowlist" mode: ONLY allow videos matching an enabled category or an allowed keyword
  if (matchedAllowedKeyword) {
    return { allowed: true, detectedCategories };
  }

  // If a detected category is explicitly disabled, reject immediately even at url_only stage
  const disabledDetected = detectedCategories.find((cat) => policy.categories[cat] === false);
  if (disabledDetected) {
    const label = getCategoryLabel(disabledDetected);
    return {
      allowed: false,
      policyType: "category_blocked",
      matchedCategory: disabledDetected,
      matchedCategoryLabel: label,
      detectedCategories,
      reason: `${policy.customBlockMessage} (النوع غير المسموح: ${label}).`,
    };
  }

  // Defer "not_in_allowlist" until metadata/title/filename is available
  if (input.stage === "url_only") {
    return { allowed: true, detectedCategories };
  }

  const hasEnabledCategoryMatch = detectedCategories.some((cat) => policy.categories[cat] === true);
  if (hasEnabledCategoryMatch) {
    return { allowed: true, detectedCategories };
  }

  const allowedLabels = VIDEO_CATEGORY_CATALOG.filter((c) => policy.categories[c.key]).map((c) => c.label);
  const allowedSummary =
    allowedLabels.length > 0
      ? `الأنواع المسموحة حاليًا: ${allowedLabels.slice(0, 4).join("، ")}${allowedLabels.length > 4 ? "…" : ""}.`
      : policy.allowedKeywords.length > 0
        ? `التحميل محصور في الكلمات المسموحة من الإدارة فقط.`
        : "لا توجد أنواع فيديوهات مفعّلة حاليًا من الإدارة.";

  return {
    allowed: false,
    policyType: "not_in_allowlist",
    detectedCategories,
    reason: `${policy.customBlockMessage} ${allowedSummary}`,
  };
}
