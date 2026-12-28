import { checkContentSafety, ContentSafetyBlockedError } from "../shared/content-safety";
import { evaluateVideoPolicy, VideoPolicyBlockedError, type VideoDownloadPolicy } from "../shared/video-policy";
import { MAX_LOCAL_VIDEO_BYTES, validatePickedVideo, validateVideoHeader } from "./local-media";

export type LocalPickedVideo = { uri: string; name: string; mimeType?: string | null; size?: number | null };
export type LocalFileSystem = {
  documentDirectory: string | null;
  copyAsync(options: { from: string; to: string }): Promise<void>;
  moveAsync(options: { from: string; to: string }): Promise<void>;
  getInfoAsync(uri: string): Promise<{ exists: boolean; size?: number }>;
  readAsStringAsync(uri: string, options: { encoding: "utf8"; position: number; length: number }): Promise<string>;
  deleteAsync(uri: string, options: { idempotent: boolean }): Promise<void>;
};

export async function copyVideoIntoApp(
  asset: LocalPickedVideo,
  fileSystem: LocalFileSystem,
  id = `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
  videoPolicy?: VideoDownloadPolicy,
): Promise<{ id: string; uri: string; extension: string }> {
  const safety = checkContentSafety({ filename: asset.name, url: asset.uri });
  if (safety.blocked) {
    throw new ContentSafetyBlockedError(safety.reason, safety.category);
  }
  if (videoPolicy) {
    const policyCheck = evaluateVideoPolicy(
      { filename: asset.name, url: asset.uri, requestedFormat: "video", stage: "full" },
      videoPolicy,
    );
    if (!policyCheck.allowed) {
      throw new VideoPolicyBlockedError(policyCheck.reason, policyCheck);
    }
  }
  const sourceInfo = await fileSystem.getInfoAsync(asset.uri);
  if (!sourceInfo.exists) throw new Error("تعذّر قراءة الملف الذي اخترته من منتقي الجهاز.");
  const sourceSize = asset.size ?? sourceInfo.size;
  if (typeof sourceSize !== "number" || !Number.isFinite(sourceSize) || sourceSize <= 0) {
    throw new Error("تعذّر التحقق من حجم الفيديو؛ لم يبدأ النسخ.");
  }
  const extension = validatePickedVideo({ ...asset, size: sourceSize });
  const directory = fileSystem.documentDirectory;
  if (!directory) throw new Error("تعذّر الوصول إلى مساحة التطبيق الداخلية.");
  const temporaryUri = `${directory}awad-${id}.partial`;
  const uri = `${directory}awad-${id}.${extension}`;

  try {
    await fileSystem.copyAsync({ from: asset.uri, to: temporaryUri });
    const copied = await fileSystem.getInfoAsync(temporaryUri);
    if (!copied.exists || !copied.size || copied.size <= 0) {
      throw new Error("تعذّر التحقق من النسخة المحلية؛ لم يُضف الملف إلى السجل.");
    }
    if (copied.size > MAX_LOCAL_VIDEO_BYTES) {
      throw new Error("حجم الفيديو أكبر من الحد المسموح به (250 ميغابايت).");
    }
    const prefix = await fileSystem.readAsStringAsync(temporaryUri, { encoding: "utf8", position: 0, length: 512 });
    validateVideoHeader(prefix);
    await fileSystem.moveAsync({ from: temporaryUri, to: uri });
    return { id, uri, extension };
  } catch (error) {
    await Promise.all([
      fileSystem.deleteAsync(temporaryUri, { idempotent: true }).catch(() => undefined),
      fileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined),
    ]);
    throw error;
  }
}
