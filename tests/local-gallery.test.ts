import { describe, expect, it, vi } from "vitest";
import { saveVideoToGalleryIfRequested, type GalleryAdapter } from "../lib/local-gallery";

function mockGallery(granted: boolean): GalleryAdapter {
  return {
    requestPermissionsAsync: vi.fn().mockResolvedValue({ granted }),
    createAssetAsync: vi.fn().mockResolvedValue({ id: "gallery-1" }),
  };
}

describe("saveVideoToGalleryIfRequested", () => {
  it("does not request permission unless the user chose gallery copy", async () => {
    const gallery = mockGallery(true);
    await expect(saveVideoToGalleryIfRequested("file:///app/video.mp4", false, gallery)).resolves.toEqual({ note: "" });
    expect(gallery.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(gallery.createAssetAsync).not.toHaveBeenCalled();
  });

  it("keeps the app-private copy if gallery permission is denied", async () => {
    const gallery = mockGallery(false);
    const result = await saveVideoToGalleryIfRequested("file:///app/video.mp4", true, gallery);
    expect(result.note).toMatch(/بقيت النسخة داخل التطبيق/);
    expect(result.mediaAssetId).toBeUndefined();
    expect(gallery.requestPermissionsAsync).toHaveBeenCalledOnce();
    expect(gallery.createAssetAsync).not.toHaveBeenCalled();
  });

  it("creates a gallery asset only after permission is granted", async () => {
    const gallery = mockGallery(true);
    await expect(saveVideoToGalleryIfRequested("file:///app/video.mp4", true, gallery)).resolves.toEqual({ mediaAssetId: "gallery-1", note: "" });
    expect(gallery.createAssetAsync).toHaveBeenCalledWith("file:///app/video.mp4");
  });
});
