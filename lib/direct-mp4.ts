import { classifyVideoUrl } from "./share-url";

// Keep the Android client well below the larger limit for local file imports.
export const MAX_DIRECT_MP4_BYTES = 16 * 1024 * 1024;
const MP4_HEADER_BYTES = 16;
// Exact origins only: an arbitrary hostname can resolve to the device's private network.
// These public media hosts serve static people-authorized files; redirects are never followed.
const SOURCES: Record<string, string> = {
  "interactive-examples.mdn.mozilla.net": "/media/cc0-videos/",
  "upload.wikimedia.org": "/wikipedia/commons/",
};
const invalidMedia = "الرابط لم يُرجع ملف MP4 صالحًا. لم يُحفظ أي فيديو.";

export function publicMp4Url(raw: string): URL | null {
  // A direct link is not permission to extract a social post or CDN stream.
  if (classifyVideoUrl(raw) !== "منصة أخرى") return null;
  const url = new URL(raw.trim());
  const prefix = Object.hasOwn(SOURCES, url.hostname) ? SOURCES[url.hostname] : undefined;
  if (!prefix || !url.pathname.startsWith(prefix) || /%2f|%5c/i.test(url.pathname) ||
      raw.includes("?") || raw.includes("#") || !/\.mp4$/i.test(url.pathname)) return null;
  return url;
}

type MediaFetch = (url: string, options: {
  method: "GET"; credentials: "omit"; redirect: "manual";
  headers: Record<string, string>; signal: AbortSignal;
}) => Promise<Pick<Response, "status" | "headers" | "body" | "redirected">>;

type MediaSink = {
  write(chunk: Uint8Array): Promise<void>;
  finish(): Promise<string>;
  discard(): void;
};

/** Only an explicit download action calls this. Never send the URL to an app server. */
export async function saveDirectMp4(raw: string, fetchMedia: MediaFetch, openSink: () => MediaSink): Promise<string> {
  const url = publicMp4Url(raw);
  if (!url) throw new Error("استخدم رابط HTTPS مباشرًا لملف MP4 متاح للتنزيل، من دون تسجيل دخول أو رابط موقّع.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  let sink: MediaSink | undefined;
  try {
    const response = await fetchMedia(url.href, {
      method: "GET", credentials: "omit", redirect: "manual",
      headers: { Accept: "video/mp4", "Accept-Encoding": "identity" }, signal: controller.signal,
    }).catch(() => { throw new Error("تعذّر الاتصال بمصدر الملف. تحقق من الرابط والاتصال وحاول مرة أخرى."); });
    if (response.redirected || response.status === 0 || (response.status >= 300 && response.status < 400)) {
      throw new Error("المصدر يحوّل الرابط إلى عنوان آخر. استخدم الرابط المباشر للملف.");
    }
    if ([401, 403, 429].includes(response.status)) {
      throw new Error("المصدر رفض التنزيل أو حدّ من الطلبات. استخدم خيار الحفظ الرسمي إن توفر.");
    }
    if (response.status !== 200 || !response.body) throw new Error("المصدر لم يُرجع ملفًا متاحًا للتنزيل.");
    const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    const encoding = response.headers.get("content-encoding")?.trim().toLowerCase();
    if (mime !== "video/mp4" || (encoding && encoding !== "identity")) throw new Error(invalidMedia);
    const length = response.headers.get("content-length") ?? "";
    const expected = Number(length);
    if (!/^\d+$/.test(length) || expected < MP4_HEADER_BYTES) throw new Error("تعذّر التحقق من حجم ملف MP4.");
    if (expected > MAX_DIRECT_MP4_BYTES) throw new Error("الحد الأقصى لتنزيل رابط MP4 مباشر هو 16 ميغابايت.");

    const reader = response.body.getReader();
    const header = new Uint8Array(MP4_HEADER_BYTES);
    let total = 0;
    let headerLength = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > expected) throw new Error(invalidMedia);
      if (!sink) {
        const count = Math.min(header.length - headerLength, value.length);
        header.set(value.subarray(0, count), headerLength);
        headerLength += count;
        if (headerLength < header.length) continue;
        const boxSize = new DataView(header.buffer).getUint32(0);
        if (boxSize < 16 || boxSize > expected || header[4] !== 102 || header[5] !== 116 || header[6] !== 121 || header[7] !== 112) {
          throw new Error(invalidMedia);
        }
        sink = openSink();
        await sink.write(header);
        if (value.length > count) await sink.write(value.subarray(count));
      } else {
        await sink.write(value);
      }
    }
    if (!sink || total !== expected || controller.signal.aborted) throw new Error(invalidMedia);
    return await sink.finish();
  } catch (error) {
    try { sink?.discard(); } catch { /* Preserve the download error. */ }
    if (controller.signal.aborted) throw new Error("انتهت مهلة التنزيل. لم يُحفظ الملف.");
    throw error;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
