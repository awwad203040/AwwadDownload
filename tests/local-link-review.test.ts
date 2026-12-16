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

  it("offers the authorized direct-file path for a direct HTTPS video file", () => {
    const review = reviewVideoUrl("https://cdn.example.com/video.mp4?sig=temporary");
    expect(review?.kind).toBe("direct-file");
    expect(review?.direct?.extension).toBe("mp4");
    expect(review?.guidance).toMatch(/تملك الملف أو لديك إذن/);
    expect(review?.url).toContain("sig=temporary");
  });

  it("keeps platform media CDN URLs off the direct path", () => {
    const review = reviewVideoUrl("https://video.fbcdn.net/v/example.mp4");
    expect(review?.kind).toBe("platform");
    expect(review?.direct).toBeUndefined();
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
