import { describe, expect, it } from "vitest";
import { getVideoMimeType, MAX_LOCAL_VIDEO_BYTES, validatePickedVideo, validateVideoHeader } from "../lib/local-media";

describe("validatePickedVideo", () => {
  it("maps local video extensions to their sharing MIME types", () => {
    expect(getVideoMimeType("file:///videos/clip.mov")).toBe("video/quicktime");
    expect(getVideoMimeType("file:///videos/clip.webm")).toBe("video/webm");
    expect(getVideoMimeType("file:///videos/clip.mp4")).toBe("video/mp4");
  });

  it.each([
    [{ name: "clip.mp4", mimeType: "video/mp4", size: 1024 }, "mp4"],
    [{ name: "clip.mov", mimeType: "video/quicktime", size: 1024 }, "mov"],
    [{ name: "clip.webm", mimeType: "application/octet-stream", size: 1024 }, "webm"],
  ])("accepts a supported local media file", (asset, extension) => {
    expect(validatePickedVideo(asset)).toBe(extension);
  });

  it("rejects HTML content even if it has a video-looking filename", () => {
    expect(() => validatePickedVideo({ name: "download.mp4", mimeType: "text/html", size: 100 })).toThrow(/صفحة ويب/);
    expect(() => validateVideoHeader("<!doctype html><html><body>Not found</body></html>")).toThrow(/HTML/);
    expect(() => validateVideoHeader("Access denied")).toThrow(/HTML/);
  });

  it("rejects a non-video MIME type with a video-looking filename", () => {
    expect(() => validatePickedVideo({ name: "download.mp4", mimeType: "application/pdf", size: 100 })).toThrow(/نوع الملف/);
  });

  it("rejects unknown extensions and empty files", () => {
    expect(() => validatePickedVideo({ name: "readme.txt", mimeType: "text/plain", size: 100 })).toThrow();
    expect(() => validatePickedVideo({ name: "empty.mp4", mimeType: "video/mp4", size: 0 })).toThrow(/فارغ/);
  });

  it("enforces the 250 MiB cap", () => {
    expect(() => validatePickedVideo({ name: "large.mp4", mimeType: "video/mp4", size: MAX_LOCAL_VIDEO_BYTES + 1 })).toThrow(/250 ميغابايت/);
  });
});
