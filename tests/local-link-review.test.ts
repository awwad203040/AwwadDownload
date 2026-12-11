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
