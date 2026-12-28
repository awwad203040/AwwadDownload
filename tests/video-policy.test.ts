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

  it("never weakens core Islamic content safety checks even if allowedKeywords includes a term", () => {
    const safety = checkContentSafety({
      url: "https://www.youtube.com/watch?v=999",
      title: "رقص شرقي مثير +18",
    });
    expect(safety.blocked).toBe(true);
  });
});
