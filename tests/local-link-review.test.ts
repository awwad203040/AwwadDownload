import { describe, expect, it } from "vitest";
import { reviewVideoUrl } from "../lib/local-link-review";

describe("reviewVideoUrl", () => {
  it("recognizes a YouTube post locally and points owners to official export options", () => {
    const review = reviewVideoUrl("https://youtube.com/shorts/example");
    expect(review?.platform).toBe("YouTube");
    expect(review?.guidance).toMatch(/YouTube Studio/);
    expect(review?.url).toBe("https://youtube.com/shorts/example");
  });

  it.each([
    ["https://facebook.com/share/r/example/", "Facebook", /النقاط الثلاث/],
    ["https://instagram.com/reel/example/", "Instagram", /زر «مشاركة»/],
    ["https://x.com/user/status/123", "X", /أرشيف حسابك/],
    ["https://tiktok.com/@user/video/123", "TikTok", /حفظ الفيديو/],
  ])("explains official saving steps for %s", (url, platform, pattern) => {
    const review = reviewVideoUrl(url);
    expect(review?.platform).toBe(platform);
    expect(review?.guidance).toMatch(pattern);
    expect(review?.guidance).toMatch(/استيراد فيديو من الهاتف/);
  });

  it("does not provide a downloader for Messenger links", () => {
    const review = reviewVideoUrl("https://messenger.com/t/example");
    expect(review?.platform).toBe("Messenger");
    expect(review?.guidance).toMatch(/لا يُنزّل التطبيق الرسائل/);
  });

  it("fails closed for direct media URLs whose redirects cannot be verified", () => {
    const review = reviewVideoUrl("https://cdn.example/video.mp4?sig=temporary");
    expect(review?.guidance).toMatch(/التحقق من كل تحويل/);
    expect(review?.url).toContain("sig=temporary");
  });

  it.each([
    "http://youtube.com/watch?v=example",
    "https://user:pass@youtube.com/watch?v=example",
    "https://youtube.com:8443/watch?v=example",
    "not a URL",
  ])("rejects unsafe or malformed link: %s", (url) => {
    expect(reviewVideoUrl(url)).toBeNull();
  });
});
