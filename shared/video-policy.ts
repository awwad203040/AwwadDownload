/**
 * Admin-configurable Video Download Policy engine.
 *
 * Allows the administrator to allow or disallow specific videos and downloads across
 * both the Android mobile app and Windows desktop app in real time:
 * - Specific blocked URLs / video links / short links / channel & account links / domains (`blockedUrls`)
 * - Custom blocked words (`blockedKeywords`) and multi-word phrases / sentences (`blockedPhrases`)
 * - Content categories (religious, educational, news, sports, comedy, gaming, music, movies, shorts, live)
 * - Mode: "blocklist" (allow all except blocked types/rules) or "allowlist" (only allow selected types/keywords)
 * - Media formats (video MP4 / audio MP3)
 * - Optional maximum video duration in minutes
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
  customRulesEnabled: boolean;
  mode: VideoPolicyMode;
  allowVideo: boolean;
  allowAudio: boolean;
  maxDurationMinutes: number;
  categories: Record<VideoCategoryKey, boolean>;
  blockedUrls: string[];
  blockedKeywords: string[];
  blockedPhrases: string[];
  allowedUrls: string[];
  allowedKeywords: string[];
  allowedPhrases: string[];
  customBlockMessage: string;
};

export const DEFAULT_VIDEO_DOWNLOAD_POLICY: VideoDownloadPolicy = {
  enabled: true,
  customRulesEnabled: true,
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
  blockedUrls: [],
  blockedKeywords: [],
  blockedPhrases: [],
  allowedUrls: [],
  allowedKeywords: [],
  allowedPhrases: [],
  customBlockMessage: DEFAULT_POLICY_BLOCK_MESSAGE,
};

export type VideoPolicyInput = {
  url?: string;
  resolvedUrl?: string;
  uploaderUrl?: string;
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
  policyType?:
    | "url_blocked"
    | "phrase_blocked"
    | "keyword_blocked"
    | "category_blocked"
    | "not_in_allowlist"
    | "format_blocked"
    | "duration_blocked";
  matchedCategory?: VideoCategoryKey;
  matchedCategoryLabel?: string;
  matchedKeyword?: string;
  matchedPhrase?: string;
  matchedUrl?: string;
  detectedCategories: VideoCategoryKey[];
};

export class VideoPolicyBlockedError extends Error {
  readonly policyBlocked = true;
  readonly policyType?: VideoPolicyResult["policyType"];
  readonly matchedCategory?: VideoCategoryKey;
  readonly matchedCategoryLabel?: string;
  readonly matchedKeyword?: string;
  readonly matchedPhrase?: string;
  readonly matchedUrl?: string;

  constructor(
    message = DEFAULT_POLICY_BLOCK_MESSAGE,
    details?: Pick<
      VideoPolicyResult,
      "policyType" | "matchedCategory" | "matchedCategoryLabel" | "matchedKeyword" | "matchedPhrase" | "matchedUrl"
    >,
  ) {
    super(message);
    this.name = "VideoPolicyBlockedError";
    this.policyType = details?.policyType;
    this.matchedCategory = details?.matchedCategory;
    this.matchedCategoryLabel = details?.matchedCategoryLabel;
    this.matchedKeyword = details?.matchedKeyword;
    this.matchedPhrase = details?.matchedPhrase;
    this.matchedUrl = details?.matchedUrl;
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

const TRACKING_QUERY_PARAMS = new Set([
  "si",
  "igsh",
  "igshid",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "_t",
  "_r",
  "s",
  "t",
  "feature",
  "pp",
  "app",
  "ref",
  "ref_src",
  "ref_url",
  "mibext",
  "mibextid",
  "rdid",
  "share_url",
]);

function safeDecodeUri(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function normalizeHostForPolicy(hostname: string): string {
  const clean = hostname
    .trim()
    .toLowerCase()
    .replace(/^(?:www|m|mobile|web)\./, "")
    .replace(/\.$/, "");
  if (clean === "twitter.com" || clean.endsWith(".twitter.com")) {
    return "x.com";
  }
  if (clean === "fb.com" || clean.endsWith(".fb.com")) {
    return "facebook.com";
  }
  return clean;
}

function looksLikeUrlOrDomainRule(raw: string): boolean {
  const t = raw.trim();
  if (!t || /\s/.test(t)) return false;
  if (/^https?:\/\//i.test(t)) return true;
  if (/^@[\w.\u0621-\u064A-]{2,}$/u.test(t)) return true;
  return /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/.*)?$/i.test(t);
}

type ParsedPolicyUrl = {
  raw: string;
  handleOnly?: string;
  host: string;
  path: string;
  pathLower: string;
  mediaKey?: string;
  importantQuery: Array<[string, string]>;
};

function extractCanonicalMediaKey(host: string, pathname: string, searchParams: URLSearchParams): string | undefined {
  // YouTube video IDs (case-sensitive 11-char IDs across youtube.com/watch, youtu.be, /shorts/, /live/, /embed/)
  if (host === "youtu.be") {
    const seg = pathname.split("/").filter(Boolean)[0] || "";
    if (/^[A-Za-z0-9_-]{6,20}$/.test(seg)) return `yt:${seg}`;
  }
  if (host === "youtube.com" || host.endsWith(".youtube.com")) {
    const v = searchParams.get("v") || "";
    if (/^[A-Za-z0-9_-]{6,20}$/.test(v)) return `yt:${v}`;
    const m = pathname.match(/^\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{6,20})(?:\/|$)/);
    if (m?.[1]) return `yt:${m[1]}`;
  }

  // TikTok video IDs
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
    const m = pathname.match(/\/(?:video|photo|v)\/(\d{8,26})(?:\/|\.html|$)/i);
    if (m?.[1]) return `tt:${m[1]}`;
  }

  // Instagram reel / post / tv shortcodes (case-sensitive)
  if (host === "instagram.com" || host.endsWith(".instagram.com")) {
    const m = pathname.match(/^\/(?:(?:[^/]+)\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,36})(?:\/|$)/);
    if (m?.[1]) return `ig:${m[1]}`;
  }

  // X / Twitter status IDs
  if (host === "x.com") {
    const m = pathname.match(/\/status(?:es)?\/(\d{8,26})(?:\/|$)/i);
    if (m?.[1]) return `x:${m[1]}`;
  }

  // Facebook video / reel / share IDs
  if (host === "facebook.com" || host.endsWith(".facebook.com")) {
    const v = searchParams.get("v") || "";
    if (/^\d{7,26}$/.test(v)) return `fb:${v}`;
    const m = pathname.match(/\/(?:reel|videos)\/(?:[^/]+\/)?(\d{7,26})(?:\/|$)/i);
    if (m?.[1]) return `fb:${m[1]}`;
    const shareMatch = pathname.match(/\/share\/(?:v|r)\/([A-Za-z0-9_-]{5,36})(?:\/|$)/);
    if (shareMatch?.[1]) return `fbshare:${shareMatch[1]}`;
  }
  if (host === "fb.watch") {
    const seg = pathname.split("/").filter(Boolean)[0] || "";
    if (seg) return `fbwatch:${seg}`;
  }

  return undefined;
}

function parseUrlForPolicy(rawInput: string): ParsedPolicyUrl | null {
  const trimmed = rawInput
    .trim()
    .replace(/^[<"'({\s]+|[>"')}\s]+$/g, "")
    .trim();
  if (!trimmed) return null;

  if (/^@[\w.\u0621-\u064A-]{2,}$/u.test(trimmed)) {
    const h = safeDecodeUri(trimmed.slice(1)).toLowerCase();
    return {
      raw: trimmed,
      handleOnly: h,
      host: "",
      path: "",
      pathLower: "",
      importantQuery: [],
    };
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:?#].*)?$/i.test(trimmed)
      ? `https://${trimmed}`
      : "";
  if (!withScheme) return null;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = normalizeHostForPolicy(parsed.hostname);
    if (!host || !host.includes(".")) return null;

    const mediaKey = extractCanonicalMediaKey(host, parsed.pathname, parsed.searchParams);
    const decodedPath = safeDecodeUri(parsed.pathname).replace(/\/+$/, "");
    const importantQuery: Array<[string, string]> = [];
    parsed.searchParams.forEach((val, key) => {
      const cleanKey = key.toLowerCase();
      if (!TRACKING_QUERY_PARAMS.has(cleanKey) && val.trim()) {
        importantQuery.push([cleanKey, val.trim()]);
      }
    });
    importantQuery.sort((a, b) => a[0].localeCompare(b[0]));

    return {
      raw: trimmed,
      host,
      path: decodedPath,
      pathLower: decodedPath.toLowerCase(),
      mediaKey,
      importantQuery,
    };
  } catch {
    return null;
  }
}

function canonicalRuleDedupeKey(parsed: ParsedPolicyUrl): string {
  if (parsed.handleOnly) return `handle:@${parsed.handleOnly}`;
  if (parsed.mediaKey) return `media:${parsed.mediaKey}`;
  const q = parsed.importantQuery.map(([k, v]) => `${k}=${v}`).join("&");
  return `url:${parsed.host}${parsed.pathLower}${q ? `?${q}` : ""}`;
}

export function parseBlockedUrlsInput(raw: unknown): string[] {
  const pieces: string[] = [];
  const splitUrlChunk = (chunk: string) => {
    const parts = chunk
      .split(/[\r\n\s،]+|,(?=\s*(?:https?:\/\/|@|(?:[a-z0-9-]+\.)+[a-z]{2,}))/i)
      .map((s) => s.trim())
      .filter(Boolean);
    pieces.push(...parts);
  };

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string") splitUrlChunk(item);
    }
  } else if (typeof raw === "string") {
    splitUrlChunk(raw);
  }

  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const rawItem of pieces) {
    const trimmed = rawItem
      .trim()
      .replace(/^[<"'({\s]+|[>"')}\s]+$/g, "")
      .slice(0, 500);
    if (!trimmed) continue;
    const parsed = parseUrlForPolicy(trimmed);
    if (!parsed) continue;
    const key = canonicalRuleDedupeKey(parsed);
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
    if (cleaned.length >= 200) break;
  }
  return cleaned;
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
    const trimmed = rawItem.trim().slice(0, 120);
    if (!trimmed) continue;
    const normKey = looksLikeUrlOrDomainRule(trimmed)
      ? trimmed.toLowerCase()
      : normalizeTextForSafety(trimmed).toLowerCase();
    if (!normKey || seen.has(normKey)) continue;
    seen.add(normKey);
    cleaned.push(trimmed);
    if (cleaned.length >= 200) break;
  }
  return cleaned;
}

export function parsePhrasesInput(raw: unknown): string[] {
  const list: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string") {
        // Keep commas inside individual array items intact so full sentences work naturally
        list.push(...item.split(/[\r\n|؛]+/));
      }
    }
  } else if (typeof raw === "string") {
    list.push(...raw.split(/[\r\n|؛]+/));
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const rawItem of list) {
    const trimmed = rawItem.trim().slice(0, 240);
    if (!trimmed) continue;
    const normKey = looksLikeUrlOrDomainRule(trimmed)
      ? trimmed.toLowerCase()
      : normalizeTextForSafety(trimmed).toLowerCase();
    if (!normKey || seen.has(normKey)) continue;
    seen.add(normKey);
    cleaned.push(trimmed);
    if (cleaned.length >= 200) break;
  }
  return cleaned;
}

export function normalizeVideoDownloadPolicy(raw: unknown): VideoDownloadPolicy {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      ...DEFAULT_VIDEO_DOWNLOAD_POLICY,
      categories: { ...DEFAULT_VIDEO_DOWNLOAD_POLICY.categories },
      blockedUrls: [],
      blockedKeywords: [],
      blockedPhrases: [],
      allowedUrls: [],
      allowedKeywords: [],
      allowedPhrases: [],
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
    customRulesEnabled: rec.customRulesEnabled !== false,
    mode: rec.mode === "allowlist" ? "allowlist" : "blocklist",
    allowVideo: rec.allowVideo !== false,
    allowAudio: rec.allowAudio !== false,
    maxDurationMinutes,
    categories,
    blockedUrls: parseBlockedUrlsInput(rec.blockedUrls),
    blockedKeywords: parseKeywordsInput(rec.blockedKeywords),
    blockedPhrases: parsePhrasesInput(rec.blockedPhrases),
    allowedUrls: parseBlockedUrlsInput(rec.allowedUrls),
    allowedKeywords: parseKeywordsInput(rec.allowedKeywords),
    allowedPhrases: parsePhrasesInput(rec.allowedPhrases),
    customBlockMessage,
  };
}

function collectCandidateUrls(input: VideoPolicyInput): ParsedPolicyUrl[] {
  const rawCandidates = new Set<string>();
  if (input.url) rawCandidates.add(input.url);
  if (input.resolvedUrl) rawCandidates.add(input.resolvedUrl);
  if (input.uploaderUrl) rawCandidates.add(input.uploaderUrl);
  if (input.shareText) {
    const matches = input.shareText.match(/https?:\/\/\S+/gi);
    if (matches) {
      for (const m of matches) rawCandidates.add(m);
    }
  }
  const parsedList: ParsedPolicyUrl[] = [];
  for (const c of rawCandidates) {
    const p = parseUrlForPolicy(c);
    if (p && !p.handleOnly) parsedList.push(p);
  }
  return parsedList;
}

export function matchesBlockedUrlRule(
  ruleRaw: string,
  candidates: ParsedPolicyUrl[],
  uploader?: string,
): boolean {
  const rule = parseUrlForPolicy(ruleRaw);
  if (!rule) return false;

  // @handle rule (matches channel/account handle in any URL path or uploader name)
  if (rule.handleOnly) {
    const handle = rule.handleOnly;
    if (uploader) {
      const cleanUp = uploader.trim().replace(/^@/, "").toLowerCase();
      if (cleanUp === handle) return true;
    }
    for (const cand of candidates) {
      const segs = cand.pathLower.split("/").filter(Boolean);
      if (segs.some((seg) => seg === `@${handle}` || seg === handle)) {
        return true;
      }
    }
    return false;
  }

  // Canonical video/post ID match across platform URL variants (youtu.be vs youtube.com/watch vs /shorts, etc.)
  if (rule.mediaKey) {
    for (const cand of candidates) {
      if (cand.mediaKey && cand.mediaKey === rule.mediaKey) {
        return true;
      }
    }
  }

  for (const cand of candidates) {
    const hostMatches = cand.host === rule.host || cand.host.endsWith(`.${rule.host}`);
    if (!hostMatches) continue;

    // Domain-wide rule (e.g. "dailymotion.com" or "https://tiktok.com/")
    if (!rule.pathLower && rule.importantQuery.length === 0) {
      return true;
    }

    // Path prefix match on segment boundary (e.g. "/@badchannel" matches "/@badchannel" & "/@badchannel/video/123", NOT "/@badchannel2")
    const pathMatches =
      !rule.pathLower ||
      cand.pathLower === rule.pathLower ||
      cand.pathLower.startsWith(`${rule.pathLower}/`);
    if (!pathMatches) continue;

    if (rule.importantQuery.length > 0) {
      const candMap = new Map(cand.importantQuery);
      const allParamsMatch = rule.importantQuery.every(([k, v]) => candMap.get(k) === v);
      if (!allParamsMatch) continue;
    }

    return true;
  }

  return false;
}

// Whole-word Arabic boundary helpers (applied after normalizeTextForSafety)
const AR_PRE = "(?:^|[^\\u0621-\\u064A])";
const AR_SUF = "(?:$|[^\\u0621-\\u064A])";
const AR_CLITIC = "(?:ال|و|ب|ل|ك|ف|وال|بال|كال|فال|لل)?";

const FIXED_AL_WORDS = new Set([
  "الله",
  "اللهم",
  "الذي",
  "التي",
  "الذين",
  "اللاتي",
  "اللايي",
  "اللي",
  "الان",
  "اليوم",
  "الف",
]);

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

function buildWordOrPhraseRegex(normTerm: string): RegExp | null {
  const tokens = normTerm.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  const firstChar = tokens[0]?.[0] || "";
  const lastToken = tokens[tokens.length - 1] || "";
  const lastChar = lastToken[lastToken.length - 1] || "";

  const startBoundary = /[\u0621-\u064A]/.test(firstChar)
    ? AR_PRE
    : /[a-z0-9]/i.test(firstChar)
      ? "(?:^|[^a-z0-9])"
      : "(?:^|\\s|[^\\u0621-\\u064Aa-z0-9])";

  const endBoundary = /[\u0621-\u064A]/.test(lastChar)
    ? AR_SUF
    : /[a-z0-9]/i.test(lastChar)
      ? "(?:$|[^a-z0-9])"
      : "(?:$|\\s|[^\\u0621-\\u064Aa-z0-9])";

  const tokenPatterns = tokens.map((tok) => {
    if (/^[\u0621-\u064A]+$/.test(tok)) {
      let stem = tok;
      if (
        tok.startsWith("ال") &&
        tok.length >= 5 &&
        !FIXED_AL_WORDS.has(tok)
      ) {
        stem = tok.slice(2);
      }
      const escapedStem = stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return stem.length >= 3 ? `${AR_CLITIC}${escapedStem}` : escapedStem;
    }
    return tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  });

  return new RegExp(`${startBoundary}${tokenPatterns.join("\\s+")}${endBoundary}`, "iu");
}

function matchesTermOrSentence(
  normalizedText: string,
  collapsedText: string,
  term: string,
  candidates?: ParsedPolicyUrl[],
  uploader?: string,
): boolean {
  if (candidates && looksLikeUrlOrDomainRule(term)) {
    if (matchesBlockedUrlRule(term, candidates, uploader)) return true;
  }

  const normStd = normalizeTextForSafety(term, false).toLowerCase();
  if (!normStd) return false;
  const reStd = buildWordOrPhraseRegex(normStd);
  if (reStd && (reStd.test(normalizedText) || (collapsedText !== normalizedText && reStd.test(collapsedText)))) {
    return true;
  }

  const normCollapsed = normalizeTextForSafety(term, true).toLowerCase();
  if (normCollapsed && normCollapsed !== normStd) {
    const reCol = buildWordOrPhraseRegex(normCollapsed);
    if (reCol && reCol.test(collapsedText)) return true;
  }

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

  const combinedText = [
    input.title || "",
    input.description || "",
    input.uploader || "",
    input.uploaderUrl || "",
    input.filename || "",
    input.shareText || "",
    input.url || "",
    input.resolvedUrl || "",
  ].join(" ");
  const norm = normalizeTextForSafety(combinedText, false).toLowerCase();
  const collapsed = normalizeTextForSafety(combinedText, true).toLowerCase();

  const needCandidateUrls =
    policy.customRulesEnabled &&
    (policy.blockedUrls.length > 0 ||
      policy.allowedUrls.length > 0 ||
      policy.blockedKeywords.some(looksLikeUrlOrDomainRule) ||
      policy.blockedPhrases.some(looksLikeUrlOrDomainRule) ||
      policy.allowedKeywords.some(looksLikeUrlOrDomainRule) ||
      policy.allowedPhrases.some(looksLikeUrlOrDomainRule));
  const candidateUrls = needCandidateUrls ? collectCandidateUrls(input) : [];

  // 1. Admin custom block rules (Blocked URLs, Blocked Phrases/Sentences, Blocked Keywords)
  // Always take highest priority whenever customRulesEnabled is active, regardless of category mode.
  if (policy.customRulesEnabled) {
    for (const blockedUrl of policy.blockedUrls) {
      if (matchesBlockedUrlRule(blockedUrl, candidateUrls, input.uploader)) {
        return {
          allowed: false,
          policyType: "url_blocked",
          matchedUrl: blockedUrl,
          detectedCategories,
          reason: `${policy.customBlockMessage} (هذا الرابط أو المصدر محظور من إدارة التطبيق).`,
        };
      }
    }

    for (const phrase of policy.blockedPhrases) {
      if (matchesTermOrSentence(norm, collapsed, phrase, candidateUrls, input.uploader)) {
        return {
          allowed: false,
          policyType: "phrase_blocked",
          matchedPhrase: phrase,
          detectedCategories,
          reason: `${policy.customBlockMessage} (تم منعه لاحتوائه على عبارة محظورة: «${phrase}»).`,
        };
      }
    }

    for (const kw of policy.blockedKeywords) {
      if (matchesTermOrSentence(norm, collapsed, kw, candidateUrls, input.uploader)) {
        return {
          allowed: false,
          policyType: "keyword_blocked",
          matchedKeyword: kw,
          detectedCategories,
          reason: `${policy.customBlockMessage} (تم منعه بسبب الكلمة المحظورة: «${kw}»).`,
        };
      }
    }
  }

  if (!policy.enabled) {
    return { allowed: true, detectedCategories };
  }

  // 2. Format restriction (video vs audio)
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

  // 3. Maximum duration limit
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

  // 4. Explicit custom allowlist rules (Allowed URLs, Allowed Phrases, Allowed Keywords)
  // Can allow a video in allowlist mode or exempt it from a blocked category.
  // Core Islamic content safety and explicit custom block rules above ALWAYS remain enforced.
  const matchedAllowedRule =
    policy.customRulesEnabled &&
    (policy.allowedUrls.some((u) => matchesBlockedUrlRule(u, candidateUrls, input.uploader)) ||
      policy.allowedPhrases.some((p) => matchesTermOrSentence(norm, collapsed, p, candidateUrls, input.uploader)) ||
      policy.allowedKeywords.some((kw) => matchesTermOrSentence(norm, collapsed, kw, candidateUrls, input.uploader)));

  if (matchedAllowedRule) {
    return { allowed: true, detectedCategories };
  }

  if (policy.mode === "blocklist") {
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
    return { allowed: true, detectedCategories };
  }

  // 5. "allowlist" mode: ONLY allow videos matching an enabled category or custom allowlist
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

  const hasCustomAllowEntries =
    policy.allowedUrls.length > 0 || policy.allowedPhrases.length > 0 || policy.allowedKeywords.length > 0;
  const allowedLabels = VIDEO_CATEGORY_CATALOG.filter((c) => policy.categories[c.key]).map((c) => c.label);
  const allowedSummary =
    allowedLabels.length > 0
      ? `الأنواع المسموحة حاليًا: ${allowedLabels.slice(0, 4).join("، ")}${allowedLabels.length > 4 ? "…" : ""}.`
      : hasCustomAllowEntries
        ? `التحميل محصور في قائمة المسموحات المعتمدة من الإدارة فقط.`
        : "لا توجد أنواع فيديوهات مفعّلة حاليًا من الإدارة.";

  return {
    allowed: false,
    policyType: "not_in_allowlist",
    detectedCategories,
    reason: `${policy.customBlockMessage} ${allowedSummary}`,
  };
}
