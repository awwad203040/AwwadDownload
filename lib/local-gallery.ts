export type GalleryAdapter = {
  requestPermissionsAsync(writeOnly: true, granularPermissions: ["video"]): Promise<{ granted: boolean }>;
  createAssetAsync(uri: string): Promise<{ id: string }>;
};

export type GallerySaveResult = { mediaAssetId?: string; note: string };

export async function saveVideoToGalleryIfRequested(
  uri: string,
  requested: boolean,
  gallery: GalleryAdapter,
): Promise<GallerySaveResult> {
  if (!requested) return { note: "" };
  try {
    const permission = await gallery.requestPermissionsAsync(true, ["video"]);
    if (!permission.granted) return { note: " بقيت النسخة داخل التطبيق لأن إذن المعرض لم يُمنح." };
    const asset = await gallery.createAssetAsync(uri);
    return { mediaAssetId: asset.id, note: "" };
  } catch {
    return { note: " بقيت النسخة داخل التطبيق، وتعذر حفظ نسخة في المعرض." };
  }
}
