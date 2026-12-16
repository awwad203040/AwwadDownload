import { describe, expect, it, vi } from "vitest";
import {
  classifyDirectFileUrl,
  downloadDirectFile,
  preflightDirectFile,
  validateDirectContentLength,
  validateDirectContentType,
  validateRedirectTarget,
  type DirectDownloadFileSystem,
  type DirectFileInfo,
} from "../lib/direct-file";
import { MAX_LOCAL_VIDEO_BYTES } from "../lib/local-media";

const info: DirectFileInfo = {
  url: "https://files.example.com/videos/my%20clip.mp4",
  host: "files.example.com",
  extension: "mp4",
  fileName: "my%20clip.mp4",
  title: "my clip",
};

function headers(map: Record<string, string>) {
  return { get: (name: string) => map[name.toLowerCase()] ?? null };
}

function mockFs(overrides: Partial<DirectDownloadFileSystem> = {}): DirectDownloadFileSystem {
  return {
    documentDirectory: "file:///app/documents/",
    createDownloadResumable: vi.fn((_url, _uri, _options, callback) => ({
      downloadAsync: vi.fn(async () => {
        callback({ totalBytesWritten: 500, totalBytesExpectedToWrite: 1000 });
        callback({ totalBytesWritten: 1000, totalBytesExpectedToWrite: 1000 });
        return { uri: "file:///app/documents/awad-x.partial", status: 200, headers: { "content-type": "video/mp4" }, mimeType: "video/mp4" };
      }),
      cancelAsync: vi.fn().mockResolvedValue(undefined),
    })),
    getInfoAsync: vi.fn().mockResolvedValue({ exists: true, size: 1000 }),
    readAsStringAsync: vi.fn().mockResolvedValue("\u0000\u0000\u0000\u0018ftypmp42"),
    moveAsync: vi.fn().mockResolvedValue(undefined),
    deleteAsync: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("classifyDirectFileUrl", () => {
  it("accepts an authorized-style HTTPS direct video file", () => {
    const result = classifyDirectFileUrl("https://files.example.com/videos/my%20clip.mp4?download=1");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.info.extension).toBe("mp4");
      expect(result.info.title).toBe("my clip");
      expect(result.info.host).toBe("files.example.com");
    }
  });

  it.each([
    "https://cdn.example.com/movie.mov",
    "https://cdn.example.com/movie.webm",
    "https://cdn.example.com/movie.m4v",
  ])("accepts known video extension: %s", (url) => {
    expect(classifyDirectFileUrl(url).ok).toBe(true);
  });

  it.each([
    ["http://files.example.com/video.mp4", /HTTPS فقط/],
    ["https://user:pass@files.example.com/video.mp4", /بيانات دخول/],
    ["https://files.example.com:8443/video.mp4", /المنفذ/],
    ["https://localhost/video.mp4", /مرفوض/],
    ["https://192.168.1.10/video.mp4", /مرفوض/],
    ["https://[::1]/video.mp4", /مرفوض/],
    ["https://server.internal/video.mp4", /مرفوض/],
    ["https://files.example.com/page.html", /امتداد فيديو/],
    ["https://files.example.com/download?id=7", /امتداد فيديو/],
    ["not a URL", /غير صالح/],
  ])("rejects dangerous or non-file link %s", (url, pattern) => {
    const result = classifyDirectFileUrl(url);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(pattern);
  });

  it.each([
    "https://facebook.com/share/r/example/",
    "https://facebook.com/video.mp4",
    "https://instagram.com/reel/example/",
    "https://x.com/user/status/123",
    "https://tiktok.com/@user/video/123",
    "https://youtube.com/watch?v=example",
    "https://messenger.com/t/example",
    "https://video.fbcdn.net/v/example.mp4",
    "https://scontent.cdninstagram.com/v/example.mp4",
    "https://rr1.googlevideo.com/videoplayback.mp4",
    "https://v16.tiktokcdn.com/example.mp4",
    "https://video.twimg.com/example.mp4",
  ])("keeps platform and platform-CDN links off the direct path: %s", (url) => {
    expect(classifyDirectFileUrl(url).ok).toBe(false);
  });
});

describe("direct content validation", () => {
  it("accepts video and generic content types only", () => {
    expect(() => validateDirectContentType("video/mp4")).not.toThrow();
    expect(() => validateDirectContentType("application/octet-stream")).not.toThrow();
    expect(() => validateDirectContentType("text/html; charset=utf-8")).toThrow(/HTML/);
    expect(() => validateDirectContentType("application/json")).toThrow(/ليس فيديو/);
    expect(() => validateDirectContentType(null)).toThrow(/لم يعلن/);
  });

  it("enforces the declared size cap", () => {
    expect(validateDirectContentLength("1234")).toBe(1234);
    expect(validateDirectContentLength(null)).toBeNull();
    expect(() => validateDirectContentLength("0")).toThrow(/فارغ/);
    expect(() => validateDirectContentLength(String(MAX_LOCAL_VIDEO_BYTES + 1))).toThrow(/250/);
  });

  it("rejects redirect targets that are internal or platform hosts", () => {
    expect(() => validateRedirectTarget("https://cdn.example.com/signed/video")).not.toThrow();
    expect(() => validateRedirectTarget("http://cdn.example.com/video.mp4")).toThrow();
    expect(() => validateRedirectTarget("https://192.168.0.5/video.mp4")).toThrow();
    expect(() => validateRedirectTarget("https://youtube.com/watch?v=x")).toThrow(/منصة/);
    expect(() => validateRedirectTarget("https://video.fbcdn.net/example.mp4")).toThrow();
  });
});

describe("preflightDirectFile", () => {
  it("verifies final URL, content type and size without credentials", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      status: 200,
      url: "https://cdn.example.com/signed/clip",
      headers: headers({ "content-type": "video/mp4", "content-length": "1000" }),
      body: { cancel: vi.fn().mockResolvedValue(undefined) },
    });
    await expect(preflightDirectFile(info, fetchImpl as never)).resolves.toEqual({
      finalUrl: "https://cdn.example.com/signed/clip",
      contentType: "video/mp4",
      contentLength: 1000,
    });
    expect(fetchImpl).toHaveBeenCalledWith(info.url, expect.objectContaining({ method: "HEAD", credentials: "omit", redirect: "follow" }));
  });

  it("rejects HTML, oversize declarations and bad redirect targets", async () => {
    const htmlFetch = vi.fn().mockResolvedValue({
      status: 200, url: info.url,
      headers: headers({ "content-type": "text/html", "content-length": "500" }),
      body: { cancel: vi.fn().mockResolvedValue(undefined) },
    });
    await expect(preflightDirectFile(info, htmlFetch as never)).rejects.toThrow(/HTML/);

    const bigFetch = vi.fn().mockResolvedValue({
      status: 200, url: info.url,
      headers: headers({ "content-type": "video/mp4", "content-length": String(MAX_LOCAL_VIDEO_BYTES + 1) }),
      body: { cancel: vi.fn().mockResolvedValue(undefined) },
    });
    await expect(preflightDirectFile(info, bigFetch as never)).rejects.toThrow(/250/);

    const internalFetch = vi.fn().mockResolvedValue({
      status: 200, url: "https://10.0.0.8/video.mp4",
      headers: headers({ "content-type": "video/mp4", "content-length": "500" }),
      body: { cancel: vi.fn().mockResolvedValue(undefined) },
    });
    await expect(preflightDirectFile(info, internalFetch as never)).rejects.toThrow(/مرفوض/);
  });

  it("falls back to a ranged GET when HEAD is not allowed", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce({ status: 405, url: info.url, headers: headers({}), body: { cancel: vi.fn().mockResolvedValue(undefined) } })
      .mockResolvedValueOnce({
        status: 206, url: info.url,
        headers: headers({ "content-type": "video/mp4", "content-range": "bytes 0-0/1000" }),
        body: { cancel: vi.fn().mockResolvedValue(undefined) },
      });
    await expect(preflightDirectFile(info, fetchImpl as never)).resolves.toMatchObject({ contentType: "video/mp4" });
    expect(fetchImpl).toHaveBeenLastCalledWith(info.url, expect.objectContaining({ method: "GET" }));
  });
});

describe("downloadDirectFile", () => {
  it("downloads to a partial file, verifies it, then moves it into the library", async () => {
    const fs = mockFs();
    const progress: number[] = [];
    const handle = downloadDirectFile(info, fs, {
      id: "test-direct",
      preflight: false,
      onProgress: ({ ratio }) => { if (ratio !== null) progress.push(ratio); },
    });
    await expect(handle.promise).resolves.toEqual({
      id: "test-direct",
      uri: "file:///app/documents/awad-test-direct.mp4",
      extension: "mp4",
      size: 1000,
    });
    expect(progress).toEqual([0.5, 1]);
    expect(fs.moveAsync).toHaveBeenCalledWith({
      from: "file:///app/documents/awad-test-direct.partial",
      to: "file:///app/documents/awad-test-direct.mp4",
    });
    expect(fs.deleteAsync).not.toHaveBeenCalled();
  });

  it("cancels and cleans up when progress exceeds the size cap", async () => {
    const cancelAsync = vi.fn().mockResolvedValue(undefined);
    const fs = mockFs({
      createDownloadResumable: vi.fn((_url, _uri, _options, callback) => ({
        downloadAsync: vi.fn(async () => {
          callback({ totalBytesWritten: MAX_LOCAL_VIDEO_BYTES + 1, totalBytesExpectedToWrite: -1 });
          return undefined;
        }),
        cancelAsync,
      })),
    });
    const handle = downloadDirectFile(info, fs, { id: "too-big", preflight: false });
    await expect(handle.promise).rejects.toThrow(/250 ميغابايت/);
    expect(cancelAsync).toHaveBeenCalled();
    expect(fs.deleteAsync).toHaveBeenCalledWith("file:///app/documents/awad-too-big.partial", { idempotent: true });
    expect(fs.moveAsync).not.toHaveBeenCalled();
  });

  it("rejects an HTML payload after download and cleans up", async () => {
    const fs = mockFs({
      readAsStringAsync: vi.fn().mockResolvedValue("<!doctype html><html><body>login</body></html>"),
    });
    const handle = downloadDirectFile(info, fs, { id: "html", preflight: false });
    await expect(handle.promise).rejects.toThrow(/HTML/);
    expect(fs.deleteAsync).toHaveBeenCalled();
    expect(fs.moveAsync).not.toHaveBeenCalled();
  });

  it("supports user cancellation and cleans the partial file", async () => {
    let resolveDownload: (value: undefined) => void = () => undefined;
    const fs = mockFs({
      createDownloadResumable: vi.fn(() => ({
        downloadAsync: vi.fn(() => new Promise<undefined>((resolve) => { resolveDownload = resolve; })),
        cancelAsync: vi.fn(async () => { resolveDownload(undefined); }),
      })),
    });
    const handle = downloadDirectFile(info, fs, { id: "cancelled", preflight: false });
    await vi.waitFor(() => expect(fs.createDownloadResumable).toHaveBeenCalled());
    await handle.cancel();
    await expect(handle.promise).rejects.toThrow(/إلغاء التنزيل/);
    expect(fs.deleteAsync).toHaveBeenCalledWith("file:///app/documents/awad-cancelled.partial", { idempotent: true });
  });
});
