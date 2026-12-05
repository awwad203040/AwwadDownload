export type VideoPlatform = "YouTube" | "Instagram" | "Facebook" | "X";

const PLATFORM_HOSTS: Record<VideoPlatform, string[]> = {
  YouTube: ["youtube.com", "youtu.be", "youtube-nocookie.com"],
  Instagram: ["instagram.com"],
  Facebook: ["facebook.com", "fb.watch"],
  X: ["x.com", "twitter.com"],
};

export function extractUrlFromText(text?: string | null): string | null {
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  return match[0].replace(/[),.;!?\]}،؛]+$/u, "");
}

export function classifyVideoUrl(raw: string): VideoPlatform | null {
  try {
    const parsed = new URL(raw.trim());
    if (!/^https?:$/.test(parsed.protocol)) return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    return (Object.entries(PLATFORM_HOSTS) as [VideoPlatform, string[]][]).find(
      ([, domains]) => domains.some((domain) => host === domain || host.endsWith(`.${domain}`)),
    )?.[0] ?? null;
  } catch {
    return null;
  }
}

export function getPlatformGlyph(platform: VideoPlatform | null): string {
  switch (platform) {
    case "YouTube": return "play-circle";
    case "Instagram": return "camera-outline";
    case "Facebook": return "facebook";
    case "X": return "alpha-x-circle";
    default: return "link-variant";
  }
}
