import { describe, expect, it } from "vitest";
import {
  BLOCKED_CONTENT_BUTTON_LABEL,
  BLOCKED_CONTENT_CARD_TITLE,
  checkContentSafety,
  INAPPROPRIATE_CONTENT_MESSAGE,
} from "../shared/content-safety";

describe("content-safety classifier (Islamic & cultural protection)", () => {
  it("uses the exact required Arabic card title, message, and disabled button label", () => {
    expect(BLOCKED_CONTENT_CARD_TITLE).toBe("محتوى ممنوع خادش للحياء");
    expect(BLOCKED_CONTENT_BUTTON_LABEL).toBe("هذا المحتوى ممنوع ولن يتم تحميله");
    expect(INAPPROPRIATE_CONTENT_MESSAGE).toBe(
      "تحميل هذه الفيديوهات ممنوعة لأنها خادشة للحياء ومنافية للإسلام والعادات والتقاليد. لن يتم تنزيل هذا المحتوى أو استيراده.",
    );
  });

  it("blocks known adult domains immediately", () => {
    expect(checkContentSafety({ url: "https://www.pornhub.com/view_video.php?viewkey=123" })).toMatchObject({
      blocked: true,
      category: "adult_domain",
      reason: INAPPROPRIATE_CONTENT_MESSAGE,
    });
    expect(checkContentSafety({ url: "https://onlyfans.com/example" }).blocked).toBe(true);
    expect(checkContentSafety({ resolvedUrl: "https://m.xvideos.com/video123" }).blocked).toBe(true);
  });

  it("blocks dancing, belly dancers, and waist-shaking in Arabic and English", () => {
    expect(checkContentSafety({ title: "فيديو رقص شرقي مثير" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "أشهر الراقصات في الحفل" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "فتاة تقوم بـ هز الوسط في الحفل" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "رقققققص بلدي بالليل" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "رَقْصٌ وشو كامل" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "Belly dance performance live" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "Twerking challenge viral" }).blocked).toBe(true);
    expect(checkContentSafety({ filename: "رقص_حفلة_2026.mp4" }).blocked).toBe(true);
  });

  it("blocks kissing, nudity, body exposure, pornographic, 18+, and child-unsafe content", () => {
    expect(checkContentSafety({ title: "لقطات بوس وتقبيل ساخنة" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "بووووسة حميمية" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "مشاهد قبلات في الفيلم" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "Romantic kissing scene HD" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "مشاهد عري وكشف الجسد" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "إطلالة عارية تمامًا" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "مقطع سكس خطير" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "سـكـس" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "فيديو ممنوع للأطفال" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "فيلم للكبار فقط +١٨" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "محتوى +18 خادش للحياء" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "Not for kids 18+ explicit video" }).blocked).toBe(true);
    expect(checkContentSafety({ title: "Leaked nudes and topless clip" }).blocked).toBe(true);
    // URL-encoded Arabic keyword in URL path
    expect(
      checkContentSafety({
        url: `https://example.com/watch/${encodeURIComponent("رقص-عاري")}`,
      }).blocked,
    ).toBe(true);
  });

  it("blocks age-restricted, non-family-friendly, and RTA-rated metadata", () => {
    expect(checkContentSafety({ isFamilyFriendly: false }).blocked).toBe(true);
    expect(checkContentSafety({ possiblySensitive: true }).blocked).toBe(true);
    expect(checkContentSafety({ ageRestricted: true }).blocked).toBe(true);
    expect(checkContentSafety({ rating: "RTA-5042-1996-1400-1577-RTA" }).blocked).toBe(true);
    expect(checkContentSafety({ rating: "adult" }).blocked).toBe(true);
  });

  it("does NOT false-positive on innocent Arabic and English words like البوسنة and عريس", () => {
    expect(checkContentSafety({ title: "رحلة سياحية جميلة إلى البوسنة والهرسك" }).blocked).toBe(false);
    expect(checkContentSafety({ title: "فرح عريس وعروسة في القاهرة سيارة عربية" }).blocked).toBe(false);
    expect(checkContentSafety({ title: "تعريف ببرنامج التحليل السعري للسوق" }).blocked).toBe(false);
    expect(checkContentSafety({ title: "دعاء قبل الإفطار في شهر رمضان المبارك" }).blocked).toBe(false);
    expect(checkContentSafety({ title: "موعد الحلقة المقبلة من البرنامج الوثائقي" }).blocked).toBe(false);
    expect(checkContentSafety({ title: "تاريخ قبيلة عربية أصيلة" }).blocked).toBe(false);
    expect(checkContentSafety({ title: "كابوس مرعب في قصة قصيرة" }).blocked).toBe(false);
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
    expect(checkContentSafety({ title: "Classic assistant class in Essex 1800 documentary" }).blocked).toBe(false);
    expect(checkContentSafety({ title: "أفضل 20 هدف في تاريخ كرة القدم" }).blocked).toBe(false);
    expect(checkContentSafety({ filename: "رحلة_البوسنة_2026.mp4" }).blocked).toBe(false);
  });
});
