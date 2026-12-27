/**
 * Content safety classifier for blocking immodest, dancing, nudity, kissing,
 * sexually explicit, adult (18+), and child-inappropriate content that violates
 * Islamic values and traditions.
 *
 * Pure TypeScript with zero React Native or Node-only dependencies so both
 * the mobile app (OTA-updatable) and the Cloud Run API share the exact same rules.
 */

export const BLOCKED_CONTENT_CARD_TITLE = "محتوى ممنوع خادش للحياء";
export const BLOCKED_CONTENT_BUTTON_LABEL = "هذا المحتوى ممنوع ولن يتم تحميله";
export const INAPPROPRIATE_CONTENT_MESSAGE =
  "تحميل هذه الفيديوهات ممنوعة لأنها خادشة للحياء ومنافية للإسلام والعادات والتقاليد. لن يتم تنزيل هذا المحتوى أو استيراده.";

export type ContentSafetyInput = {
  url?: string;
  resolvedUrl?: string;
  title?: string;
  description?: string;
  uploader?: string;
  filename?: string;
  shareText?: string;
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
  "youjizz.com",
  "drtuber.com",
  "porntrex.com",
  "hqporner.com",
  "motherless.com",
  "xnxx.health",
  "xvideos.red",
];

// Whole-word English patterns (case-insensitive) to avoid false positives
// like "classic", "analysis", "essex", "assistant", "grass", "pass", "documentary".
const ENGLISH_EXPLICIT_PATTERNS: RegExp[] = [
  // Pornography / adult sites / explicit acts
  /\b(?:porn|porno|pornography|pornstar|xxx|xvideos|xnxx|xhamster|pornhub|redtube|youporn|brazzers|onlyfans|hentai|nsfw|erotic|erotica|camgirl|camwhore|stripper|striptease|gangbang|creampie|blowjob|handjob|titjob|deepthroat|dildo|masturbate|masturbation|masturbating|orgasm|milf|bdsm|fetish|playboy|escort|prostitute)\b/i,
  // Nudity / body exposure / revealing attire
  /\b(?:nude|nudes|naked|nudity|topless|brale?ss|bikini|lingerie|boob|boobs|tit|tits|titties|pussy|cock|dick|penis|vagina|nipple|nipples|buttocks|cleavage|undress|undressing|upskirt|cameltoe|softcore|hardcore\s+sex|sex\s+tape|sex\s+video|sextape|hot\s+sex|adult\s+(?:video|content|film|movie|only)|adults\s+only|explicit\s+(?:sex|content|nudity)|full\s+nude|leaked\s+nudes?|not\s+for\s+kids|mature\s+only|18\s+only|sexy|seductive|sensual|provocative|body\s+exposure)\b/i,
  // Dancing / belly dance / twerking / strip dance
  /\b(?:belly\s*dance|belly\s*dancer|belly\s*dancing|twerk|twerking|lap\s*dance|pole\s*dance|strip\s*dance|sexy\s*dance|hot\s*dance|sensual\s*dance|dance|dances|dancing|dancer|dancers|shake\s+(?:booty|hips|waist|ass)|booty\s+shake|hip\s+shake)\b/i,
  // Kissing / makeout
  /\b(?:kiss|kisses|kissing|french\s+kiss|makeout|make\s+out|making\s+out|lip\s+lock|smooch|smooching)\b/i,
  // 18+ / 21+ / RTA tags
  /(?:^|[^\da-z])(?:\+\s*(?:18|21)|(?:18|21)\s*\+)(?![\da-z])/i,
  /\brta-5042-1996-1400-1577-rta\b/i,
];

// Arabic whole-word boundary helpers.
// Applied AFTER normalizing hamzas (أإآٱ -> ا), ى -> ي, ة -> ه, stripping diacritics & tatweel.
const AR_PRE = "(?:^|[^\\u0621-\\u064A])";
const AR_SUF = "(?:$|[^\\u0621-\\u064A])";
const AR_CLITIC = "(?:ال|و|ب|ل|ك|ف|وال|بال|كال|فال|لل)?";

function arWord(pattern: string): RegExp {
  return new RegExp(`${AR_PRE}${AR_CLITIC}(?:${pattern})${AR_SUF}`, "u");
}

function arPhrase(pattern: string): RegExp {
  return new RegExp(`${AR_PRE}(?:${pattern})${AR_SUF}`, "u");
}

// All patterns below are written in normalized Arabic form (ا instead of أ/إ/آ, ي instead of ى, ه instead of ة)
const ARABIC_EXPLICIT_PATTERNS: RegExp[] = [
  // Pornographic / sexually explicit
  arWord("اباحي|اباحيه|اباحيات|سكس|سيكس|سكسي|بورن|بورنو|بزاز|شرموطه|قحبه|منيك|منيوك|زب|طيز|كس|عاهره|دعاره|فجور|زنا|لواط|سحاق|استمناء|عاده\\s+سريه"),
  arWord("نيك|ينيك|تنيك|جماع|ممارسه\\s+الجنس|اوضاع\\s+جنسيه"),
  arPhrase("(?:مقطع|فيديو|مشهد|مشاهد|محتوي|افلام|لقطات|صور)\\s+(?:جنسي|جنسيه|سكس|اباحي|اباحيه|فاضح|فاضحه|ساخن|ساخنه|جريء|جريئه|مخله|مخل|حميمي|حميميه)"),
  // Nudity & body exposure (whole words only -> never matches عريس / عروسة / عربية / تعريف / سعري)
  arWord("عري|عاري|عاريه|عراه|تعري|متعري|متعريه|تعر|عريان|عريانه|عوره|عورات|بكيني|بيكيني|لانجري|مايوه|مفاتن|مفاتنها|مفاتنه"),
  arPhrase("(?:كشف|اظهار|ابراز)\\s+(?:ال)?(?:جسد|جسم|عوره|صدر|مفاتن|مؤخره|فخذ|افخاذ|ساق|سيقان)"),
  arPhrase("(?:شبه\\s+عاري|شبه\\s+عاريه|ملابس\\s+داخليه|ملابس\\s+فاضحه|ملابس\\s+مثيره|صدر\\s+مكشوف|جسم\\s+مكشوف|جسد\\s+مكشوف|مشاهد\\s+عري|مشهد\\s+عري|مقاطع\\s+عري|لقطات\\s+عري|صور\\s+عاريه|عري\\s+كامل)"),
  // Dancing / belly dancers / waist shaking
  arWord("رقص|رقصه|رقصات|راقص|راقصه|راقصات|رقاصه|رقاصات|يرقص|ترقص|نرقص|ارقص|رقصت|يرقصون|يرقصن|ترقصين"),
  arPhrase("(?:هز|تهز|يهز)\\s+(?:ال)?(?:وسط|وسطها|خصر|خصرها|مؤخره|مؤخرتها|ارداف|اردافها|جسم|جسمها|جسد|جسدها|صدر|صدرها)"),
  // Kissing (whole words only -> never matches البوسنة or قبل "before" or قبيلة or قبول or المقبلة)
  arWord("بوس|بوسه|بوسات|يبوس|تبوس|تبويس|بوسني|تبوسه|يبوسها|بوسها|تقبيل|يقبلها|تقبله|يقبلان|قبلات"),
  arPhrase("(?:قبله|بوسه)\\s+(?:ساخنه|حميمه|فرنسيه|جريئه|رومانسيه|شفاه|فم|علي\\s+الفم)"),
  // Immodest / anti-Islamic / child-unsafe / 18+
  arPhrase("(?:خادش|خادشه|مخل|مخله|منافي|منافيه)\\s+(?:للحياء|بالحياء|للاداب|بالاداب|للاخلاق|بالاخلاق|للاسلام|بالاسلام|للدين|للشريعه)"),
  arPhrase("(?:ممنوع|غير\\s+مناسب|لا\\s+يناسب|غير\\s+ملائم|لا\\s+يصلح)\\s+(?:لل)?اطفال"),
  arPhrase("(?:للكبار\\s+فقط|مخصص\\s+للكبار|فوق\\s+18|فوق\\s+21|اكبر\\s+من\\s+18|مثير\\s+جنسيا|ايحاءات\\s+جنسيه|مشاهد\\s+اغراء|اغراء\\s+جنسي)"),
  arWord("فاحش|فاحشه|فاضح|فاضحه|اغراء|مغريه|خليع|خليعه|ماجن|ماجنه"),
  /(?:^|[^\d])(?:\+\s*(?:18|21)|(?:18|21)\s*\+)(?!\d)/u,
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

export function decodeSafeRecursive(value: string, maxDepth = 3): string {
  let current = value;
  for (let i = 0; i < maxDepth; i++) {
    try {
      const decoded = decodeURIComponent(current.replace(/\+/g, " "));
      if (decoded === current) break;
      current = decoded;
    } catch {
      break;
    }
  }
  return current;
}

function normalizeArabicDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

export function normalizeTextForSafety(text: string, collapseAllRepeats = false): string {
  let out = normalizeArabicDigits(decodeSafeRecursive(text))
    // Remove Arabic tatweel, diacritics, and zero-width invisible chars
    .replace(/[\u0640\u064B-\u065F\u0670\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    // Normalize Arabic letter forms (hamzas, alef maqsura, ta marbuta)
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    // Convert separators commonly used in URLs & filenames into spaces (preserve '+' for 18+)
    .replace(/[-_./\\?&=#:|~,;()[\]{}'"`]+/g, " ");

  if (collapseAllRepeats) {
    // Collapse any repeated letter (e.g. "بوووس" -> "بوس", "رقققص" -> "رقص", "عرييي" -> "عري")
    out = out.replace(/([\u0621-\u064Aa-zA-Z])\1+/gu, "$1");
  } else {
    // Collapse 3+ repeated letters down to 2 so valid double letters like "kiss"/"boobs"/"twerk" stay intact
    out = out.replace(/([\u0621-\u064Aa-zA-Z])\1{2,}/gu, "$1$1");
  }

  return out.replace(/\s+/g, " ").trim();
}

function matchesPatterns(normalized: string): boolean {
  if (!normalized) return false;
  for (const re of ENGLISH_EXPLICIT_PATTERNS) {
    if (re.test(normalized)) return true;
  }
  for (const re of ARABIC_EXPLICIT_PATTERNS) {
    if (re.test(normalized)) return true;
  }
  return false;
}

function matchesExplicitKeyword(text: string): boolean {
  if (!text) return false;
  const standardNorm = normalizeTextForSafety(text, false);
  if (matchesPatterns(standardNorm)) return true;
  const collapsedNorm = normalizeTextForSafety(text, true);
  if (collapsedNorm !== standardNorm && matchesPatterns(collapsedNorm)) return true;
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
    input.filename || "",
    input.shareText || "",
    input.url || "",
    input.resolvedUrl || "",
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
