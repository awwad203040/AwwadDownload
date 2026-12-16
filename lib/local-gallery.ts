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
  if (!requested) return { note: " الفيديو محفوظ داخل التطبيق وفي السجل." };
  try {
    const permission = await gallery.requestPermissionsAsync(true, ["video"]);
    if (!permission.granted) return { note: " بقيت النسخة داخل التطبيق وفي السجل لأن إذن المعرض لم يُمنح." };
    const asset = await gallery.createAssetAsync(uri);
    return { mediaAssetId: asset.id, note: " وحُفظت نسخة منه في معرض الصور أيضًا." };
  } catch {
    return { note: " بقيت النسخة داخل التطبيق وفي السجل، وتعذر حفظ نسخة في المعرض." };
  }
}
