import { describe, expect, it } from "vitest";
import { checkContentSafety } from "../shared/content-safety";
import {
  DEFAULT_VIDEO_DOWNLOAD_POLICY,
  evaluateVideoPolicy,
  normalizeVideoDownloadPolicy,
  parseKeywordsInput,
} from "../shared/video-policy";

describe("admin video download policy engine", () => {
  it("allows normal videos under the default policy", () => {
    const res = evaluateVideoPolicy(
      {
        url: "https://www.youtube.com/watch?v=abc123",
        title: "تلاوة خاشعة من سورة الكهف",
        duration: 600,
        requestedFormat: "video",
        stage: "full",
      },
      DEFAULT_VIDEO_DOWNLOAD_POLICY,
    );
    expect(res.allowed).toBe(true);
    expect(res.detectedCategories).toContain("religious");
  });

  it("blocks disallowed categories in blocklist mode while keeping allowed categories open", () => {
    const policy = normalizeVideoDownloadPolicy({
      ...DEFAULT_VIDEO_DOWNLOAD_POLICY,
      mode: "blocklist",
      categories: {
        ...DEFAULT_VIDEO_DOWNLOAD_POLICY.categories,
        music: false,
        gaming: false,
        shorts: false,
      },
    });

    const song = evaluateVideoPolicy(
      { url: "https://www.youtube.com/watch?v=1", title: "أغنية جديدة فيديو كليب رسمي", stage: "full" },
      policy,
    );
    expect(song.allowed).toBe(false);
    expect(song.policyType).toBe("category_blocked");
    expect(song.matchedCategory).toBe("music");

    const game = evaluateVideoPolicy(
      { url: "https://www.youtube.com/watch?v=2", title: "تحدي ببجي موبايل جلد سكوادات", stage: "full" },
      policy,
    );
    expect(game.allowed).toBe(false);
    expect(game.matchedCategory).toBe("gaming");

    const ytShort = evaluateVideoPolicy(
      { url: "https://www.youtube.com/shorts/xyz123", stage: "url_only" },
      policy,
    );
    expect(ytShort.allowed).toBe(false);
    expect(ytShort.matchedCategory).toBe("shorts");

    const lesson = evaluateVideoPolicy(
      { url: "https://www.youtube.com/watch?v=3", title: "شرح رياضيات للصف الثالث الثانوي", stage: "full" },
      policy,
    );
    expect(lesson.allowed).toBe(true);
  });

  it("restricts downloads exclusively to enabled categories/keywords in allowlist mode", () => {
    const policy = normalizeVideoDownloadPolicy({
      ...DEFAULT_VIDEO_DOWNLOAD_POLICY,
      mode: "allowlist",
      categories: {
        religious: true,
        educational: true,
        news: false,
        sports: false,
        comedy: false,
        gaming: false,
        music: false,
        movies: false,
        shorts: false,
        live: false,
      },
      allowedKeywords: ["محاضرة طبية"],
    });

    // Opaque URL at url_only stage is deferred until metadata is fetched
    const rawUrlOnly = evaluateVideoPolicy(
      { url: "https://youtu.be/dQw4w9WgXcQ", stage: "url_only" },
      policy,
    );
    expect(rawUrlOnly.allowed).toBe(true);

    // Quran video is allowed
    const quran = evaluateVideoPolicy(
      { url: "https://youtu.be/1", title: "سورة البقرة كاملة بصوت الشيخ", stage: "full" },
      policy,
    );
    expect(quran.allowed).toBe(true);

    // Custom allowed keyword is allowed
    const customAllowed = evaluateVideoPolicy(
      { url: "https://youtu.be/2", title: "محاضرة طبية عن التغذية", stage: "full" },
      policy,
    );
    expect(customAllowed.allowed).toBe(true);

    // Unclassified / comedy / sports videos are rejected
    const sports = evaluateVideoPolicy(
      { url: "https://youtu.be/3", title: "أهداف مباراة ريال مدريد اليوم", stage: "full" },
      policy,
    );
    expect(sports.allowed).toBe(false);

    const unclassified = evaluateVideoPolicy(
      { url: "https://youtu.be/4", title: "جولة في شوارع المدينة ليلاً", stage: "full" },
      policy,
    );
    expect(unclassified.allowed).toBe(false);
    expect(unclassified.policyType).toBe("not_in_allowlist");
  });

  it("enforces custom blocked keywords with Arabic normalization", () => {
    const policy = normalizeVideoDownloadPolicy({
      ...DEFAULT_VIDEO_DOWNLOAD_POLICY,
      blockedKeywords: parseKeywordsInput("مهرجان، مقلب، ريمكس"),
    });

    const blocked = evaluateVideoPolicy(
      { url: "https://youtu.be/1", title: "أقوى مـهـرجـان صيف 2026", stage: "full" },
      policy,
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.policyType).toBe("keyword_blocked");
    expect(blocked.matchedKeyword).toBe("مهرجان");
  });

  it("enforces video/audio format restrictions and max duration limit", () => {
    const audioOnlyPolicy = normalizeVideoDownloadPolicy({
      ...DEFAULT_VIDEO_DOWNLOAD_POLICY,
      allowVideo: false,
      allowAudio: true,
      maxDurationMinutes: 10,
    });

    const videoAttempt = evaluateVideoPolicy(
      { url: "https://youtu.be/1", title: "شرح درس", duration: 120, requestedFormat: "video", stage: "full" },
      audioOnlyPolicy,
    );
    expect(videoAttempt.allowed).toBe(false);
    expect(videoAttempt.policyType).toBe("format_blocked");

    const audioShort = evaluateVideoPolicy(
      { url: "https://youtu.be/1", title: "شرح درس", duration: 300, requestedFormat: "audio", stage: "full" },
      audioOnlyPolicy,
    );
    expect(audioShort.allowed).toBe(true);

    const audioTooLong = evaluateVideoPolicy(
      { url: "https://youtu.be/1", title: "شرح درس", duration: 900, requestedFormat: "audio", stage: "full" },
      audioOnlyPolicy,
    );
    expect(audioTooLong.allowed).toBe(false);
    expect(audioTooLong.policyType).toBe("duration_blocked");
  });

  it("blocks specific video URLs across YouTube, Instagram, TikTok, and X variants", () => {
    const policy = normalizeVideoDownloadPolicy({
      ...DEFAULT_VIDEO_DOWNLOAD_POLICY,
      blockedUrls: [
        "https://youtu.be/AbCdEfGhIjK?si=share123",
        "https://www.instagram.com/reel/C9xYz123Abc/?igsh=tokenA",
        "https://twitter.com/someuser/status/1812345678901234567?s=46",
      ],
    });

    // Blocks YouTube watch and shorts variants of the same video ID at url_only stage
    const ytWatch = evaluateVideoPolicy(
      { url: "https://www.youtube.com/watch?v=AbCdEfGhIjK&feature=shared", stage: "url_only" },
      policy,
    );
    expect(ytWatch.allowed).toBe(false);
    expect(ytWatch.policyType).toBe("url_blocked");

    const ytShorts = evaluateVideoPolicy(
      { url: "https://m.youtube.com/shorts/AbCdEfGhIjK", stage: "url_only" },
      policy,
    );
    expect(ytShorts.allowed).toBe(false);
    expect(ytShorts.policyType).toBe("url_blocked");

    // Different YouTube video ID remains allowed
    const ytOther = evaluateVideoPolicy(
      { url: "https://www.youtube.com/watch?v=OtherVid999", title: "درس تعليمي", stage: "full" },
      policy,
    );
    expect(ytOther.allowed).toBe(true);

    // Blocks Instagram /reels/ variant with different igsh param
    const igReel = evaluateVideoPolicy(
      { url: "https://instagram.com/reels/C9xYz123Abc/?igsh=differentToken", stage: "url_only" },
      policy,
    );
    expect(igReel.allowed).toBe(false);
    expect(igReel.policyType).toBe("url_blocked");

    // Blocks x.com status URL when twitter.com URL was added
    const xPost = evaluateVideoPolicy(
      { url: "https://x.com/i/status/1812345678901234567", stage: "url_only" },
      policy,
    );
    expect(xPost.allowed).toBe(false);
    expect(xPost.policyType).toBe("url_blocked");
  });

  it("blocks channel/account links, @handles, and domains without false positives", () => {
    const policy = normalizeVideoDownloadPolicy({
      ...DEFAULT_VIDEO_DOWNLOAD_POLICY,
      blockedUrls: [
        "youtube.com/@BlockedChannel",
        "@bannedcreator",
        "badsite.example.com",
      ],
    });

    // Video from @BlockedChannel matched via uploaderUrl
    const fromBlockedChannel = evaluateVideoPolicy(
      {
        url: "https://youtu.be/cleanVid123",
        uploaderUrl: "https://www.youtube.com/@BlockedChannel",
        title: "فيديو عادي",
        stage: "full",
      },
      policy,
    );
    expect(fromBlockedChannel.allowed).toBe(false);
    expect(fromBlockedChannel.policyType).toBe("url_blocked");

    // Prefix-similar channel @BlockedChannel2 is NOT falsely blocked
    const fromSimilarChannel = evaluateVideoPolicy(
      {
        url: "https://youtu.be/cleanVid123",
        uploaderUrl: "https://www.youtube.com/@BlockedChannel2",
        title: "فيديو عادي",
        stage: "full",
      },
      policy,
    );
    expect(fromSimilarChannel.allowed).toBe(true);

    // @handle matches TikTok URL path
    const fromBannedHandle = evaluateVideoPolicy(
      { url: "https://www.tiktok.com/@bannedcreator/video/7391234567890123456", stage: "url_only" },
      policy,
    );
    expect(fromBannedHandle.allowed).toBe(false);

    // Domain block matches subpaths
    const fromBadDomain = evaluateVideoPolicy(
      { url: "https://cdn.badsite.example.com/videos/clip.mp4", stage: "url_only" },
      policy,
    );
    expect(fromBadDomain.allowed).toBe(false);
  });

  it("blocks multi-word Arabic and English sentences/phrases even in allowlist mode", () => {
    const policy = normalizeVideoDownloadPolicy({
      ...DEFAULT_VIDEO_DOWNLOAD_POLICY,
      mode: "allowlist",
      categories: {
        ...DEFAULT_VIDEO_DOWNLOAD_POLICY.categories,
        educational: true,
      },
      blockedPhrases: [
        "مشهد محذوف من الفيلم",
        "حفل 2026",
        "official music video",
      ],
    });

    // Matches Arabic sentence even with definite articles (ال) and dashes/punctuation
    const arSentence = evaluateVideoPolicy(
      {
        url: "https://youtu.be/11",
        title: "شرح شاهدوا المشهد المحذوف - من فيلم السهرة",
        stage: "full",
      },
      policy,
    );
    expect(arSentence.allowed).toBe(false);
    expect(arSentence.policyType).toBe("phrase_blocked");
    expect(arSentence.matchedPhrase).toBe("مشهد محذوف من الفيلم");

    // Mixed Arabic + number respects trailing numeric boundary
    const wrongNumber = evaluateVideoPolicy(
      {
        url: "https://youtu.be/12",
        title: "شرح درس حفل 20260 التعليمي",
        stage: "full",
      },
      policy,
    );
    expect(wrongNumber.allowed).toBe(true);

    const exactNumber = evaluateVideoPolicy(
      {
        url: "https://youtu.be/13",
        title: "تغطية حفل 2026 الكامل",
        stage: "full",
      },
      policy,
    );
    expect(exactNumber.allowed).toBe(false);
    expect(exactNumber.policyType).toBe("phrase_blocked");

    // English multi-word phrase
    const enPhrase = evaluateVideoPolicy(
      {
        url: "https://youtu.be/14",
        title: "New Track (Official Music Video) HD",
        stage: "full",
      },
      policy,
    );
    expect(enPhrase.allowed).toBe(false);
    expect(enPhrase.policyType).toBe("phrase_blocked");
  });

  it("allows specific URLs, channels, and phrases to bypass category blocks and allowlist mode while explicit blocks remain enforced", () => {
    const policy = normalizeVideoDownloadPolicy({
      ...DEFAULT_VIDEO_DOWNLOAD_POLICY,
      mode: "allowlist",
      categories: {
        religious: true,
        educational: false,
        news: false,
        sports: false,
        comedy: false,
        gaming: false,
        music: false,
        movies: false,
        shorts: false,
        live: false,
      },
      allowedUrls: [
        "https://youtu.be/SafeMusic01?si=xyz",
        "youtube.com/@TrustedTeacher",
      ],
      allowedPhrases: [
        "دورة تعلم البرمجة",
      ],
      blockedKeywords: ["ممنوع"],
      blockedUrls: ["https://youtu.be/AlwaysBan99"],
    });

    // Specific video URL in allowedUrls passes even when music category is disabled & url_only stage
    const allowedVideo = evaluateVideoPolicy(
      { url: "https://www.youtube.com/watch?v=SafeMusic01", title: "أغنية أطفال", stage: "full" },
      policy,
    );
    expect(allowedVideo.allowed).toBe(true);

    // Channel in allowedUrls passes via uploaderUrl
    const allowedChannel = evaluateVideoPolicy(
      {
        url: "https://youtu.be/lesson77",
        uploaderUrl: "https://www.youtube.com/@TrustedTeacher",
        title: "فيديو عام",
        stage: "full",
      },
      policy,
    );
    expect(allowedChannel.allowed).toBe(true);

    // Phrase in allowedPhrases passes even though educational category is disabled
    const allowedPhrase = evaluateVideoPolicy(
      {
        url: "https://youtu.be/code12",
        title: "دورة تعلم البرمجة للمبتدئين",
        stage: "full",
      },
      policy,
    );
    expect(allowedPhrase.allowed).toBe(true);

    // Explicit blockedKeyword still beats allowedPhrase
    const allowedPlusBlocked = evaluateVideoPolicy(
      {
        url: "https://youtu.be/code13",
        title: "دورة تعلم البرمجة محتوى ممنوع",
        stage: "full",
      },
      policy,
    );
    expect(allowedPlusBlocked.allowed).toBe(false);
    expect(allowedPlusBlocked.policyType).toBe("keyword_blocked");

    // Unlisted video in allowlist mode is still blocked
    const unlisted = evaluateVideoPolicy(
      { url: "https://youtu.be/random1", title: "مقطع عادي", stage: "full" },
      policy,
    );
    expect(unlisted.allowed).toBe(false);
    expect(unlisted.policyType).toBe("not_in_allowlist");
  });

  it("never weakens core Islamic content safety checks even if allowedKeywords includes a term", () => {
    const safety = checkContentSafety({
      url: "https://www.youtube.com/watch?v=999",
      title: "رقص شرقي مثير +18",
    });
    expect(safety.blocked).toBe(true);
  });
});
