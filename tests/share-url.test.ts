import { describe, expect, it } from "vitest";
import { classifyVideoUrl } from "../lib/share-url";

describe("classifyVideoUrl", () => {
  it.each([
    ["https://youtube.com/shorts/abc123", "YouTube"],
    ["https://www.instagram.com/reel/abc123/", "Instagram"],
    ["https://m.facebook.com/share/r/abc123", "Facebook"],
    ["https://messenger.com/t/example", "Messenger"],
    ["https://m.me/example", "Messenger"],
    ["https://x.com/user/status/123", "X"],
    ["https://www.tiktok.com/@user/video/123", "TikTok"],
    ["https://www.threads.net/@user/post/123", "Threads"],
    ["https://vimeo.com/12345", "Vimeo"],
    ["https://redd.it/abc123", "Reddit"],
    ["https://www.dailymotion.com/video/abc123", "Dailymotion"],
    ["https://www.twitch.tv/videos/123", "Twitch"],
    ["https://www.bilibili.com/video/BV123", "Bilibili"],
    ["https://pin.it/abc123", "Pinterest"],
    ["https://www.snapchat.com/spotlight/abc123", "Snapchat"],
    ["https://www.linkedin.com/posts/user_123", "LinkedIn"],
    ["https://user.tumblr.com/post/123", "Tumblr"],
    ["https://vk.com/video123", "VK"],
  ] as const)("recognizes %s as %s", (url, expected) => {
    expect(classifyVideoUrl(url)).toBe(expected);
  });

  it("classifies an unknown HTTPS host locally without requesting an extractor", () => {
    expect(classifyVideoUrl("https://video.example/watch/1")).toBe("منصة أخرى");
  });

  it("does not mistake a lookalike domain for a known platform", () => {
    expect(classifyVideoUrl("https://youtube.com.example.org/watch/1")).toBe("منصة أخرى");
  });

  it.each([
    "http://youtube.com/watch?v=123",
    "ftp://youtube.com/file.mp4",
    "https://user:pass@youtube.com/watch?v=123",
    "https://127.0.0.1/video.mp4",
    "https://192.168.1.5/video.mp4",
    "https://service.local/video.mp4",
    "https://localhost/video.mp4",
    "not a URL",
    "",
  ])("rejects unsafe or malformed input: %s", (url) => {
    expect(classifyVideoUrl(url)).toBeNull();
  });
});
