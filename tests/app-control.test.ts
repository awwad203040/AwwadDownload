import { describe, expect, it } from "vitest";
import {
  buildWhatsAppSubmissionMessage,
  carouselActiveAdIndex,
  computeExpiresAtIso,
  DEFAULT_ADVERTISER_WHATSAPP,
  DEFAULT_APP_CONTROL_CONFIG,
  isAdCurrentlyVisible,
  isVideoMediaUrl,
  normalizeAppControlConfig,
  normalizeWhatsAppDigits,
  recenterInfiniteCarouselSlot,
  remainingAdTimeLabel,
  sanitizeAdBanner,
  sanitizeAdMediaUri,
  sanitizeAdSubmission,
  sanitizeCustomShortcut,
  sanitizeHttpUrl,
  stepCarouselLeftToRight,
  stepCarouselRightToLeft,
} from "../shared/app-control";

describe("shared/app-control sanitizers", () => {
  it("allows only http and https URLs", () => {
    expect(sanitizeHttpUrl("https://example.com/offer")).toBe("https://example.com/offer");
    expect(sanitizeHttpUrl("http://example.com")).toBe("http://example.com/");
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeHttpUrl("file:///etc/passwd")).toBe("");
    expect(sanitizeHttpUrl("not a url")).toBe("");
  });

  it("allows safe sandboxed ad media URIs while rejecting unsafe file paths", () => {
    expect(sanitizeAdMediaUri("https://cdn.example.com/banner.gif")).toBe("https://cdn.example.com/banner.gif");
    expect(sanitizeAdMediaUri("file:///data/user/0/app/files/ad-media/banner1.jpg")).toBe(
      "file:///data/user/0/app/files/ad-media/banner1.jpg",
    );
    expect(sanitizeAdMediaUri("file:///etc/passwd")).toBe("");
    expect(sanitizeAdMediaUri("file:///data/ad-media/../etc/passwd")).toBe("");
  });

  it("sanitizes ad banners including back-page banners and flash fields", () => {
    expect(sanitizeAdBanner({ title: "" })).toBeNull();
    const ad = sanitizeAdBanner({
      id: "ad-1",
      title: "  عرض خاص  ",
      subtitle: "خصم على الاشتراك",
      ctaText: "اشترك",
      targetUrl: "https://example.com",
      imageUrl: "javascript:bad",
      banners: [
        "https://example.com/b1.jpg",
        "javascript:bad",
        "https://example.com/b2.png",
        "https://example.com/b1.jpg",
      ],
      flashMediaUrl: "https://example.com/promo.mp4",
      flashStyle: "neon",
      fullDescription: "تفاصيل العرض الكاملة",
      promoCode: "AWWAD20",
      advertiserName: "متجر النخبة",
      contactPhone: "+966 55-123-4567",
      openMode: "landing",
      accentColor: "#1E3A8A",
      placement: "bottom",
      clicks: 7,
    });
    expect(ad).toEqual({
      id: "ad-1",
      title: "عرض خاص",
      subtitle: "خصم على الاشتراك",
      ctaText: "اشترك",
      targetUrl: "https://example.com/",
      imageUrl: "https://example.com/b1.jpg",
      banners: ["https://example.com/b1.jpg", "https://example.com/b2.png"],
      flashMediaUrl: "https://example.com/promo.mp4",
      flashStyle: "neon",
      fullDescription: "تفاصيل العرض الكاملة",
      promoCode: "AWWAD20",
      advertiserName: "متجر النخبة",
      contactPhone: "+966 55-123-4567",
      openMode: "landing",
      badgeText: "إعلان",
      accentColor: "#1E3A8A",
      placement: "bottom",
      isActive: true,
      approvalStatus: "approved",
      clicks: 7,
    });
  });

  it("sanitizes custom shortcuts and preserves defaults cleanly", () => {
    expect(sanitizeCustomShortcut({ title: "" })).toBeNull();
    const item = sanitizeCustomShortcut({
      id: "item-1",
      title: "تواصل واتساب",
      url: "https://wa.me/966500000000",
      icon: "whatsapp",
    });
    expect(item?.title).toBe("تواصل واتساب");
    expect(item?.url).toBe("https://wa.me/966500000000");

    const cfg = normalizeAppControlConfig({
      brandName: "تطبيقي",
      enabledPlatforms: { TikTok: false },
      ads: [{ id: "a1", title: "إعلان" }],
      customItems: [item],
    });
    expect(cfg.brandName).toBe("تطبيقي");
    expect(cfg.enabledPlatforms.YouTube).toBe(true);
    expect(cfg.enabledPlatforms.TikTok).toBe(false);
    expect(cfg.ads).toHaveLength(1);
    expect(cfg.customItems).toHaveLength(1);
  });

  it("falls back to default config on invalid payload", () => {
    expect(normalizeAppControlConfig(null)).toEqual(DEFAULT_APP_CONTROL_CONFIG);
  });

  it("normalizes 002-01005352684 WhatsApp digits and upgrades untouched default promo", () => {
    expect(normalizeWhatsAppDigits(DEFAULT_ADVERTISER_WHATSAPP)).toBe("201005352684");
    const migrated = normalizeAppControlConfig({
      updatedAt: "2026-12-25T00:00:00.000Z",
      ads: [{ id: "ad-default-promo", title: "أعلن هنا", clicks: 3 }],
    });
    expect(migrated.ads[0]?.contactPhone).toBe("00201005352684");
    expect(migrated.ads[0]?.clicks).toBe(3);

    const legacyCleaned = normalizeAppControlConfig({
      ads: [
        {
          id: "ad-default-promo",
          title: "أعلن هنا",
          subtitle: "واتساب: 002-01005352684",
          fullDescription: "تواصل على 002-01005352684",
          contactPhone: "002-01005352684",
        },
      ],
    });
    expect(legacyCleaned.ads[0]?.contactPhone).toBe("00201005352684");
    expect(legacyCleaned.ads[0]?.subtitle).toBe("واتساب: 00201005352684");
    expect(legacyCleaned.ads[0]?.fullDescription).toBe("تواصل على 00201005352684");
  });

  it("handles user ad submissions, duration expiry, and WhatsApp message formatting", () => {
    const now = Date.parse("2026-12-26T12:00:00.000Z");
    const expiresIn7 = computeExpiresAtIso(7, now);
    const activeAd = sanitizeAdBanner({
      id: "ad-exp-1",
      title: "إعلان أسبوعي",
      adType: "video",
      durationDays: 7,
      startsAt: new Date(now).toISOString(),
      expiresAt: expiresIn7,
    });
    expect(activeAd?.adType).toBe("video");
    expect(activeAd?.durationDays).toBe(7);
    expect(isAdCurrentlyVisible(activeAd!, now + 2 * 86_400_000)).toBe(true);
    expect(isAdCurrentlyVisible(activeAd!, now + 8 * 86_400_000)).toBe(false);
    expect(remainingAdTimeLabel(expiresIn7, now + 8 * 86_400_000)).toBe("منتهي الصلاحية");
    expect(remainingAdTimeLabel(expiresIn7, now)).toBe("متبقي 7 أيام");

    const sub = sanitizeAdSubmission({
      id: "REQ-TEST-1",
      adType: "banner",
      title: "خصم المتجر",
      requestedDays: 14,
      banners: ["https://example.com/b.jpg", "javascript:bad"],
      status: "approved", // user input must never break sanitizer defaults
      advertiserName: "متجر النور",
      contactPhone: "01005352684",
    });
    expect(sub?.banners).toEqual(["https://example.com/b.jpg"]);
    expect(sub?.requestedDays).toBe(14);
    const waMsg = buildWhatsAppSubmissionMessage(sub!);
    expect(waMsg).toContain("REQ-TEST-1");
    expect(waMsg).toContain("أسبوعان");
    expect(waMsg).toContain("بنر إعلاني");
  });

  it("calculates left-to-right infinite carousel slots and video media detection cleanly", () => {
    expect(recenterInfiniteCarouselSlot(0, 3)).toBe(3);
    expect(recenterInfiniteCarouselSlot(2, 3)).toBe(5);
    expect(recenterInfiniteCarouselSlot(6, 3)).toBe(3);
    expect(stepCarouselLeftToRight(3, 3)).toBe(2);
    expect(stepCarouselLeftToRight(0, 3)).toBe(5);
    expect(stepCarouselRightToLeft(5, 3)).toBe(6);
    expect(carouselActiveAdIndex(2, 3)).toBe(2);
    expect(carouselActiveAdIndex(5, 3)).toBe(2);
    expect(recenterInfiniteCarouselSlot(0, 1)).toBe(0);

    expect(isVideoMediaUrl("https://cdn.example.com/ad-media/banner-abc.mp4?v=1")).toBe(true);
    expect(isVideoMediaUrl("https://cdn.example.com/ad-media/banner-abc.jpg")).toBe(false);
  });
});
