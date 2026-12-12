import { describe, expect, it } from "vitest";
import { reviewVideoUrl } from "../lib/local-link-review";

describe("reviewVideoUrl", () => {
  it("recognizes a YouTube post locally and points owners to official export options", () => {
    const review = reviewVideoUrl("https://youtube.com/shorts/example");
    expect(review?.platform).toBe("YouTube");
    expect(review?.guidance).toMatch(/YouTube Studio/);
    expect(review?.url).toBe("https://youtube.com/shorts/example");
  });

  it("does not provide a downloader for Messenger links", () => {
    const review = reviewVideoUrl("https://messenger.com/t/example");
    expect(review?.platform).toBe("Messenger");
    expect(review?.guidance).toMatch(/لا يُنزّل التطبيق الرسائل/);
  });

  it("fails closed for direct media URLs whose redirects cannot be verified", () => {
    const review = reviewVideoUrl("https://cdn.example/video.mp4?sig=temporary");
    expect(review?.guidance).toMatch(/دون تحويل أو رابط موقّع/);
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

describe("post download guidance", () => {
  it.each(["https://youtube.com/watch?v=example", "https://youtu.be/example"])("does not infer privacy from a YouTube link: %s", (url) => {
    const result = reviewVideoUrl(url);
    expect(result?.guidance).toMatch(/لم نتحقق من حالة الفيديو/);
    expect(result?.guidance).not.toMatch(/خاص|تسجيل الدخول/);
  });
  it("does not show metadata or claim availability for an Instagram Reel", () => {
    const result = reviewVideoUrl("https://www.instagram.com/reel/example/");
    expect(result?.platform).toBe("Instagram");
    expect(result?.guidance).toMatch(/التنزيل من رابط المنشور غير متاح/);
    expect(result).not.toHaveProperty("qualities");
  });
});
