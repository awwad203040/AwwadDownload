import { describe, expect, it, vi } from "vitest";
import { MAX_DIRECT_MP4_BYTES, publicMp4Url, saveDirectMp4 } from "../lib/direct-mp4";
import { reviewVideoUrl } from "../lib/local-link-review";

const direct = "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4";
const footage = new Uint8Array([0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0, 1, 2, 3]);
const writer = () => ({ write: vi.fn(async (_bytes: Uint8Array) => {}), finish: vi.fn(async () => "/movie.mp4"), discard: vi.fn() });
function mp4Response(chunks: Uint8Array[] = [footage], contentLength = footage.length, status = 200, mime = "video/mp4") {
  return new Response(new ReadableStream({ start(controller) { chunks.forEach((chunk) => controller.enqueue(chunk)); controller.close(); } }), {
    status, headers: { "content-type": mime, "content-length": String(contentLength) },
  });
}

describe("direct MP4 downloads", () => {
  it("enables only approved static media URLs in the review", () => {
    expect(reviewVideoUrl(direct)?.canDownloadMp4).toBe(true);
    expect(publicMp4Url("https://upload.wikimedia.org/wikipedia/commons/a/ab/Clip.mp4")?.hostname).toBe("upload.wikimedia.org");
  });
  it.each([
    `${direct}?signature=xyz`, `${direct}?`, `${direct}#`, "https://youtube.com/watch?v=example",
    "https://instagram.com/reel/example/", "https://x.com/account/status/123", "https://facebook.com/reel/123",
    "https://tiktok.com/@account/video/123", "https://cdninstagram.com/a.mp4", "https://127.0.0.1/a.mp4",
    "https://cdn.invalid/a.mp4", "https://constructor/x.mp4", "https://upload.wikimedia.org.evil.invalid/wikipedia/commons/a.mp4",
    "https://upload.wikimedia.org/wikipedia/private/a.mp4", "https://upload.wikimedia.org/wikipedia/commons/..%2Fprivate/a.mp4",
    direct.replace("https://", "http://"), direct.replace("https://", "https://user@"),
    direct.replace("/media", ":8080/media"),
  ])("does not touch the network for %s", async (raw) => {
    expect(publicMp4Url(raw)).toBeNull();
    const fetch = vi.fn();
    await expect(saveDirectMp4(raw, fetch, writer)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("streams a split MP4 header and remaining bytes without credentials or redirects", async () => {
    const sink = writer();
    const fetch = vi.fn(async () => mp4Response([footage.slice(0, 5), footage.slice(5, 17), footage.slice(17)]));
    await expect(saveDirectMp4(direct, fetch, () => sink)).resolves.toBe("/movie.mp4");
    expect(fetch).toHaveBeenCalledWith(direct, expect.objectContaining({ credentials: "omit", redirect: "manual" }));
    expect(sink.write.mock.calls.flatMap(([bytes]) => [...bytes])).toEqual([...footage]);
    expect(sink.finish).toHaveBeenCalledOnce();
    expect(sink.discard).not.toHaveBeenCalled();
  });
  it.each([302, 307, 401, 403, 404, 429, 206])("stops on HTTP %s without a second request or file", async (status) => {
    const fetch = vi.fn(async () => mp4Response([footage], footage.length, status));
    const openSink = vi.fn(writer);
    await expect(saveDirectMp4(direct, fetch, openSink)).rejects.toThrow();
    expect(fetch).toHaveBeenCalledOnce();
    expect(openSink).not.toHaveBeenCalled();
  });
  it("rejects HTML content, a fake MP4 box and an oversized response before opening a file", async () => {
    const openSink = vi.fn(writer);
    const mismatched = new Uint8Array(footage.length).fill(42);
    await expect(saveDirectMp4(direct, async () => mp4Response([footage], footage.length, 200, "text/html"), openSink)).rejects.toThrow();
    await expect(saveDirectMp4(direct, async () => mp4Response([mismatched]), openSink)).rejects.toThrow();
    await expect(saveDirectMp4(direct, async () => mp4Response([], MAX_DIRECT_MP4_BYTES + 1), openSink)).rejects.toThrow();
    expect(openSink).not.toHaveBeenCalled();
  });
  it("discards the partial file when the actual body is shorter or longer than announced", async () => {
    for (const response of [mp4Response([footage], footage.length + 2), mp4Response([footage, new Uint8Array([0])])]) {
      const sink = writer();
      await expect(saveDirectMp4(direct, async () => response, () => sink)).rejects.toThrow();
      expect(sink.discard).toHaveBeenCalledOnce();
      expect(sink.finish).not.toHaveBeenCalled();
    }
  });
  it("cleans up a disk failure and does not mark complete", async () => {
    const sink = writer();
    sink.write.mockRejectedValueOnce(new Error("disk full"));
    await expect(saveDirectMp4(direct, async () => mp4Response(), () => sink)).rejects.toThrow("disk full");
    expect(sink.discard).toHaveBeenCalledOnce();
    expect(sink.finish).not.toHaveBeenCalled();
  });
});
