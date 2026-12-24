import { describe, expect, it, vi } from "vitest";

vi.mock("expo-modules-core", () => ({
  requireOptionalNativeModule: () => null,
}));

import { redirectSystemPath } from "../app/+native-intent";
import { classifyVideoUrl, extractUrlFromText } from "../lib/share-url";
import {
  buildQualityOptions,
  formatDuration,
  formatFileSize,
  getConnectedSocialPlatforms,
  isAudioQuality,
  platformToAuthKey,
  qualityDisplayLabel,
  sanitizeTitle,
} from "../lib/video-downloader";

describe("video-downloader helpers", () => {
  it("builds quality options capped by detected max height plus audio options", () => {
    const options = buildQualityOptions([720, 480]);
    expect(options.map((o) => o.id)).toEqual([
      "best",
      "720",
      "480",
      "360",
      "audio-mp3",
      "audio-m4a",
    ]);
  });

  it("falls back to standard heights when none are reported", () => {
    const options = buildQualityOptions([]);
    expect(options.map((o) => o.id)).toEqual([
      "best",
      "1080",
      "720",
      "480",
      "360",
      "audio-mp3",
      "audio-m4a",
    ]);
  });

  it("formats durations and file sizes cleanly", () => {
    expect(formatDuration(95)).toBe("1:35");
    expect(formatDuration(3665)).toBe("1:01:05");
    expect(formatDuration(null)).toBe("");
    expect(formatFileSize(512 * 1024)).toBe("512 KB");
    expect(formatFileSize(5.5 * 1024 * 1024)).toBe("5.5 MB");
  });

  it("recognizes audio qualities and sanitizes titles", () => {
    expect(isAudioQuality("audio-mp3")).toBe(true);
    expect(isAudioQuality("audio-m4a")).toBe(true);
    expect(isAudioQuality("1080")).toBe(false);
    expect(qualityDisplayLabel("best")).toBe("أفضل جودة");
    expect(qualityDisplayLabel("audio-mp3")).toBe("صوت MP3");
    expect(sanitizeTitle('Video: "Test"/Part\\1?')).toBe("Video Test Part 1");
  });

  it("maps video platforms to native auth keys cleanly", async () => {
    expect(platformToAuthKey("Instagram")).toBe("instagram");
    expect(platformToAuthKey("YouTube")).toBe("youtube");
    expect(platformToAuthKey("TikTok")).toBe("tiktok");
    expect(platformToAuthKey("Facebook")).toBe("facebook");
    expect(platformToAuthKey("X")).toBe("x");
    expect(platformToAuthKey("منصة أخرى")).toBeNull();
    await expect(getConnectedSocialPlatforms()).resolves.toEqual({});
  });
});

describe("social share & open-with link handling", () => {
  it("extracts URLs from share text containing Arabic/English captions", () => {
    expect(extractUrlFromText("شوف الفيديو ده https://vm.tiktok.com/ZM12345/ رائع!")).toBe(
      "https://vm.tiktok.com/ZM12345/",
    );
    expect(extractUrlFromText("Check out https://instagr.am/reel/abc/")).toBe(
      "https://instagr.am/reel/abc/",
    );
  });

  it("recognizes short social domains", () => {
    expect(classifyVideoUrl("https://instagr.am/reel/xyz")).toBe("Instagram");
    expect(classifyVideoUrl("https://fb.com/watch/?v=123")).toBe("Facebook");
    expect(classifyVideoUrl("https://t.co/abc123")).toBe("X");
  });

  it("redirects external https links from ACTION_VIEW to home incomingUrl param", () => {
    const target = redirectSystemPath({
      path: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      initial: true,
    });
    expect(target).toBe("/?incomingUrl=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ");
    expect(redirectSystemPath({ path: "/oauth/callback", initial: false })).toBe("/oauth/callback");
  });
});
