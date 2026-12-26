import { describe, expect, it } from "vitest";
import {
  checkContentSafety,
  INAPPROPRIATE_CONTENT_MESSAGE,
} from "../shared/content-safety";

describe("content-safety classifier", () => {
  it("blocks known adult domains immediately", () => {
    expect(checkContentSafety({ url: "https://www.pornhub.com/view_video.php?viewkey=123" })).toMatchObject({
      blocked: true,
      category: "adult_domain",
      reason: INAPPROPRIATE_CONTENT_MESSAGE,
    });
    expect(checkContentSafety({ url: "https://onlyfans.com/example" }).blocked).toBe(true);
    expect(checkContentSafety({ resolvedUrl: "https://m.xvideos.com/video123" }).blocked).toBe(true);
  });

  it("blocks age-restricted, non-family-friendly, and RTA-rated metadata", () => {
    expect(checkContentSafety({ isFamilyFriendly: false }).blocked).toBe(true);
    expect(checkContentSafety({ possiblySensitive: true }).blocked).toBe(true);
    expect(checkContentSafety({ ageRestricted: true }).blocked).toBe(true);
    expect(checkContentSafety({ rating: "RTA-5042-1996-1400-1577-RTA" }).blocked).toBe(true);
    expect(checkContentSafety({ rating: "adult" }).blocked).toBe(true);
  });

  it("blocks explicit Arabic and English keywords including tatweel obfuscation and +18 tags", () => {
    expect(checkContentSafety({ title: "مقطع سكس خطير" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "فيديو جنسي غير مناسب" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "مشاهد عري كاملة" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "مقاطع إباحية +18" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "سـكـس" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "فيلم للكبار فقط" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "Explicit NSFW adult video" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "Leaked nudes viral clip" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "Best porn compilation" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "Funny moments 18+" }).blocked).toBe(true);
  });

  it("does NOT false-positive on normal Arabic and English video titles", () => {
    expect(
      checkContentSafety({
        url: "https://www.facebook.com/share/r/19zDdRk2zU/",
        title: "لكل حلم موعد، ولكل تعب ثمرة... اليوم استلم درع تخرجي في دبلوم التأهيل التربوي",
      }).blocked,
    ).toBe(false);
    expect(
      checkContentSafety({
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        title: "Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)",
      }).blocked,
    ).toBe(false);
    expect(checkContentSafety({ title: "فرح عريس وعروسة في القاهرة سيارة عربية" }).blocked).toBe(false);
    expect(checkContentSafety({ title: "تعريف ببرنامج التحليل السعري للسوق" }).blocked).toBe(false);
    expect(checkContentSafety({ title: "Classic assistant class in Essex 1800" }).blocked).toBe(false);
    expect(checkContentSafety({ title: "أفضل 20 هدف في تاريخ كرة القدم" }).blocked).toBe(false);
  });
});
