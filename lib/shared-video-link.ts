import { classifyVideoUrl, extractUrlFromText } from "./share-url";

/** Prefer the original shared text over URL guesses made by the native bridge. */
export function readSharedVideoLink(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const { text, webUrl } = payload as { text?: unknown; webUrl?: unknown };
  for (const value of [text, webUrl]) {
    if (typeof value !== "string" || value.length > 16_384) continue;
    const url = extractUrlFromText(value);
    if (url && classifyVideoUrl(url)) return url;
  }
  return null;
}
