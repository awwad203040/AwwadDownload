import { describe, expect, it } from "vitest";
import {
  DEFAULT_APP_CONTROL_CONFIG,
  normalizeAppControlConfig,
  sanitizeAdBanner,
  sanitizeCustomShortcut,
  sanitizeHttpUrl,
} from "../shared/app-control";

describe("shared/app-control sanitizers", () => {
  it("allows only http and https URLs", () => {
    expect(sanitizeHttpUrl("https://example.com/offer")).toBe("https://example.com/offer");
    expect(sanitizeHttpUrl("http://example.com")).toBe("http://example.com/");
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeHttpUrl("file:///etc/passwd")).toBe("");
    expect(sanitizeHttpUrl("not a url")).toBe("");
  });

  it("sanitizes ad banners and ignores invalid/empty items", () => {
    expect(sanitizeAdBanner({ title: "" })).toBeNull();
    const ad = sanitizeAdBanner({
      id: "ad-1",
      title: "  عرض خاص  ",
      subtitle: "خصم على الاشتراك",
      ctaText: "اشترك",
      targetUrl: "https://example.com",
      imageUrl: "javascript:bad",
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
      imageUrl: "",
      badgeText: "إعلان",
      accentColor: "#1E3A8A",
      placement: "bottom",
      isActive: true,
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
});
