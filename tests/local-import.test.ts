import { describe, expect, it, vi } from "vitest";
import { copyVideoIntoApp, type LocalFileSystem } from "../lib/local-import";
import { MAX_LOCAL_VIDEO_BYTES } from "../lib/local-media";

function mockFileSystem(sourceInfo: { exists: boolean; size?: number }, copiedInfo = sourceInfo): LocalFileSystem {
  return {
    documentDirectory: "file:///app/documents/",
    copyAsync: vi.fn().mockResolvedValue(undefined),
    moveAsync: vi.fn().mockResolvedValue(undefined),
    getInfoAsync: vi.fn().mockResolvedValueOnce(sourceInfo).mockResolvedValue(copiedInfo),
    readAsStringAsync: vi.fn().mockResolvedValue("\u0000\u0000\u0000\u0018ftypmp42"),
    deleteAsync: vi.fn().mockResolvedValue(undefined),
  };
}

const asset = { uri: "content://provider/video", name: "video.mp4", mimeType: "video/mp4", size: 1234 };

describe("copyVideoIntoApp", () => {
  it("copies a validated file to app-private storage", async () => {
    const fs = mockFileSystem({ exists: true, size: 1234 });
    await expect(copyVideoIntoApp(asset, fs, "test-1")).resolves.toEqual({
      id: "test-1",
      uri: "file:///app/documents/awad-test-1.mp4",
      extension: "mp4",
    });
    expect(fs.copyAsync).toHaveBeenCalledWith({ from: asset.uri, to: "file:///app/documents/awad-test-1.partial" });
    expect(fs.moveAsync).toHaveBeenCalledWith({ from: "file:///app/documents/awad-test-1.partial", to: "file:///app/documents/awad-test-1.mp4" });
    expect(fs.deleteAsync).not.toHaveBeenCalled();
  });

  it("cleans a partial copy when the copied file is invalid", async () => {
    const fs = mockFileSystem({ exists: true, size: 1234 }, { exists: false, size: 0 });
    await expect(copyVideoIntoApp(asset, fs, "test-2")).rejects.toThrow(/النسخة المحلية/);
    expect(fs.deleteAsync).toHaveBeenCalledWith("file:///app/documents/awad-test-2.mp4", { idempotent: true });
  });

  it("cleans a copied file that exceeds the size cap", async () => {
    const fs = mockFileSystem({ exists: true, size: 1234 }, { exists: true, size: MAX_LOCAL_VIDEO_BYTES + 1 });
    await expect(copyVideoIntoApp(asset, fs, "test-3")).rejects.toThrow(/250 ميغابايت/);
    expect(fs.deleteAsync).toHaveBeenCalled();
  });

  it("rejects HTML after copying and cleans the file", async () => {
    const fs = mockFileSystem({ exists: true, size: 1234 });
    vi.mocked(fs.readAsStringAsync).mockResolvedValueOnce("<!doctype html><html><body>Not found</body></html>");
    await expect(copyVideoIntoApp(asset, fs, "test-4")).rejects.toThrow(/HTML/);
    expect(fs.deleteAsync).toHaveBeenCalled();
  });

  it("rejects files with unmeasurable size before copying", async () => {
    const fs = mockFileSystem({ exists: true, size: undefined });
    await expect(copyVideoIntoApp({ ...asset, size: undefined }, fs, "test-5")).rejects.toThrow(/حجم الفيديو/);
    expect(fs.copyAsync).not.toHaveBeenCalled();
  });

  it("rejects MIME-marked HTML before copying and cleans after copy failures", async () => {
    const htmlFs = mockFileSystem({ exists: true, size: 200 });
    await expect(copyVideoIntoApp({ ...asset, name: "page.mp4", mimeType: "text/html" }, htmlFs, "test-6")).rejects.toThrow(/صفحة ويب/);
    expect(htmlFs.copyAsync).not.toHaveBeenCalled();

    const failingFs = mockFileSystem({ exists: true, size: 1234 });
    vi.mocked(failingFs.copyAsync).mockRejectedValueOnce(new Error("copy failed"));
    await expect(copyVideoIntoApp(asset, failingFs, "test-7")).rejects.toThrow("copy failed");
    expect(failingFs.deleteAsync).toHaveBeenCalled();
  });

  it("blocks inappropriate filenames before copying while allowing innocent names like البوسنة", async () => {
    const blockedFs = mockFileSystem({ exists: true, size: 1234 });
    await expect(
      copyVideoIntoApp({ ...asset, name: "رقص_شرقي_مثير.mp4" }, blockedFs, "test-8"),
    ).rejects.toThrow(/خادشة للحياء/);
    expect(blockedFs.copyAsync).not.toHaveBeenCalled();

    const safeFs = mockFileSystem({ exists: true, size: 1234 });
    await expect(
      copyVideoIntoApp({ ...asset, name: "رحلة_البوسنة_عريس.mp4" }, safeFs, "test-9"),
    ).resolves.toMatchObject({ id: "test-9", extension: "mp4" });
  });
});
