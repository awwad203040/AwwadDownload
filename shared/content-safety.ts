/**
 * Content safety classifier for blocking sexually explicit, nudity, adult (18+),
 * and child-inappropriate video links before preview or download.
 *
 * Pure TypeScript with zero React Native or Node-only dependencies so both
 * the mobile app (OTA-updatable) and the Cloud Run API share the exact same rules.
 */

export const INAPPROPRIATE_CONTENT_MESSAGE =
  "تم حظر هذا الفيديو: الفيديو غير مناسب وخادش للحياء أو غير ملائم للأطفال، ولا يُسمح بفحصه أو تحميله.";

export type ContentSafetyInput = {
  url?: string;
  resolvedUrl?: string;
  title?: string;
  description?: string;
  uploader?: string;
  isFamilyFriendly?: boolean | null;
  possiblySensitive?: boolean | null;
  ageRestricted?: boolean | null;
  rating?: string;
};

export type ContentSafetyResult = {
  blocked: boolean;
  reason?: string;
  category?: "adult_domain" | "age_restricted" | "explicit_keyword";
};

export class ContentSafetyBlockedError extends Error {
  readonly blocked = true;
  readonly category: ContentSafetyResult["category"];

  constructor(message = INAPPROPRIATE_CONTENT_MESSAGE, category?: ContentSafetyResult["category"]) {
    super(message);
    this.name = "ContentSafetyBlockedError";
    this.category = category;
  }
}

export function isContentSafetyBlockedError(error: unknown): boolean {
  if (error instanceof ContentSafetyBlockedError) return true;
  if (typeof error === "object" && error !== null && "blocked" in error && (error as { blocked?: unknown }).blocked === true) {
    return true;
  }
  return error instanceof Error && error.message === INAPPROPRIATE_CONTENT_MESSAGE;
}

const ADULT_DOMAINS = [
  "pornhub.com",
  "xvideos.com",
  "xnxx.com",
  "xhamster.com",
  "redtube.com",
  "youporn.com",
  "tube8.com",
  "spankbang.com",
  "eporner.com",
  "brazzers.com",
  "onlyfans.com",
  "chaturbate.com",
  "stripchat.com",
  "bongacams.com",
  "cam4.com",
  "camsoda.com",
  "myfreecams.com",
  "livejasmin.com",
  "erome.com",
  "fapello.com",
  "nhentai.net",
  "hanime.tv",
  "rule34.xxx",
  "e621.net",
  "gelbooru.com",
  "beeg.com",
  "tnaflix.com",
  "hclips.com",
  "sex.com",
  "porn.com",
  "xnxx.tv",
  "xvideos2.com",
];

// Strict word-boundary English patterns (case-insensitive) to avoid false positives
// like "classic", "analysis", "essex", "cocktail", etc.
const ENGLISH_EXPLICIT_PATTERNS: RegExp[] = [
  /\b(?:porn|porno|pornography|pornstar|xxx|xvideos|xnxx|xhamster|pornhub|redtube|youporn|brazzers|onlyfans|hentai|nsfw|erotic|erotica|camgirl|camwhore|stripper|striptease|gangbang|creampie|blowjob|handjob|titjob|deepthroat|dildo|masturbat\w*|orgasm|milf|bdsm|fetish)\b/i,
  /\b(?:nudes?|naked|nudity|boobs?|tits?|titties|pussy|cock|dick|penis|vagina|nipples?|buttocks|softcore|hardcore\s+sex|sex\s+tape|sex\s+video|sextape|hot\s+sex|adult\s+(?:video|content|film|movie|only)|explicit\s+(?:sex|content|nudity)|full\s+nude|leaked\s+nudes?)\b/i,
  /(?:^|[^\d])(?:18|21)\s*\+(?!\d)/i,
  /\brta-5042-1996-1400-1577-rta\b/i,
];

// Arabic explicit sexual / nudity / adult / child-unsafe terms bounded cleanly
// by non-Arabic letters so benign words like "عريس", "عربية", "تعريف", "سعري" never match.
const ARABIC_BOUNDARY_PREFIX = "(?:^|[^\\u0621-\\u064A])";
const ARABIC_BOUNDARY_SUFFIX = "(?:$|[^\\u0621-\\u064A])";

function arWord(pattern: string): RegExp {
  return new RegExp(`${ARABIC_BOUNDARY_PREFIX}(?:ال|و|ب|ل|ك|ف|وال|بال|كال|فال|لل)?(?:${pattern})${ARABIC_BOUNDARY_SUFFIX}`, "u");
}

const ARABIC_EXPLICIT_PATTERNS: RegExp[] = [
  arWord("إباحي|إباحية|اباحي|اباحية|اباحيات|إباحيات"),
  arWord("سكس|سيكس|سكسي|بورن|بورنو|بزاز|شرموطة|شرموطه|قحبة|قحبه|منيك|منيوك|زب|طيز|كس|عاهرة|عاهره"),
  arWord("نيك|ينيك|تنيك|جماع|ممارسة\\s+الجنس|أوضاع\\s+جنسية|اوضاع\\s+جنسية"),
  arWord("عاري|عارية|عاريه|عراة|عراه|تعر[ىي]|متعري|متعرية|متعريه|عري\\s+كامل|مشاهد\\s+عري|مشهد\\s+عري|مقاطع\\s+عري|لقطات\\s+عري|صور\\s+عارية|صور\\s+عاريه"),
  arWord("مقطع\\s+جنسي|فيديو\\s+جنسي|مشهد\\s+جنسي|مشاهد\\s+جنسية|مشاهد\\s+جنسيه|محتوى\\s+جنسي|افلام\\s+سكس|أفلام\\s+سكس|مقطع\\s+سكس|فيديو\\s+سكس|افلام\\s+اباحية|أفلام\\s+إباحية|افلام\\s+إباحية"),
  arWord("مثير\\s+جنسيا|مثير\\s+جنسيًا|إيحاءات\\s+جنسية|ايحاءات\\s+جنسية|خادش\\s+للحياء|غير\\s+مناسب\\s+للأطفال|غير\\s+مناسب\\s+للاطفال|للكبار\\s+فقط|مقاطع\\s+فاضحة|مقاطع\\s+فاضحه|فيديو\\s+فاضح|رقص\\s+إباحي|رقص\\s+اباحي|رقص\\s+عاري|رقص\\s+فاضح|استمناء|عادة\\s+سرية|عاده\\s+سريه|لواط|سحاق"),
  /(?:^|[^\d])(?:\+18|\+\s*18|18\s*\+|١٨\s*\+|\+\s*١٨)(?!\d)/u,
];

function extractHostname(rawUrl?: string): string {
  if (!rawUrl) return "";
  try {
    return new URL(rawUrl.trim()).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function isAdultDomain(rawUrl?: string): boolean {
  const host = extractHostname(rawUrl);
  if (!host) return false;
  return ADULT_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function matchesExplicitKeyword(text: string): boolean {
  if (!text) return false;
  // Normalize Arabic tatweel & diacritics so obfuscated text like "سـكـس" or "سِكْس" is still caught
  const normalized = text
    .replace(/[\u0640\u064B-\u065F\u0670]/g, "")
    .replace(/[-_./]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return false;

  for (const re of ENGLISH_EXPLICIT_PATTERNS) {
    if (re.test(normalized)) return true;
  }
  for (const re of ARABIC_EXPLICIT_PATTERNS) {
    if (re.test(normalized)) return true;
  }
  return false;
}

export function checkContentSafety(input: ContentSafetyInput): ContentSafetyResult {
  if (isAdultDomain(input.url) || isAdultDomain(input.resolvedUrl)) {
    return {
      blocked: true,
      category: "adult_domain",
      reason: INAPPROPRIATE_CONTENT_MESSAGE,
    };
  }

  const rating = (input.rating || "").toLowerCase();
  if (
    input.isFamilyFriendly === false ||
    input.possiblySensitive === true ||
    input.ageRestricted === true ||
    rating.includes("adult") ||
    rating.includes("rta-5042") ||
    rating.includes("mature") ||
    rating === "18+" ||
    rating === "nc-17"
  ) {
    return {
      blocked: true,
      category: "age_restricted",
      reason: INAPPROPRIATE_CONTENT_MESSAGE,
    };
  }

  const combinedText = [
    input.title || "",
    input.description || "",
    input.uploader || "",
    input.url ? decodeSafe(input.url) : "",
    input.resolvedUrl ? decodeSafe(input.resolvedUrl) : "",
  ].join(" ");

  if (matchesExplicitKeyword(combinedText)) {
    return {
      blocked: true,
      category: "explicit_keyword",
      reason: INAPPROPRIATE_CONTENT_MESSAGE,
    };
  }

  return { blocked: false };
}

function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
