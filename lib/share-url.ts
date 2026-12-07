export type VideoPlatform = string;

const PLATFORM_HOSTS: Array<[string, string[]]> = [
  ["YouTube", ["youtube.com", "youtu.be", "youtube-nocookie.com"]],
  ["TikTok", ["tiktok.com", "tiktokv.com", "douyin.com"]],
  ["Instagram", ["instagram.com"]],
  ["Facebook", ["facebook.com", "fb.watch"]],
  ["X", ["x.com", "twitter.com"]],
];

export function extractUrlFromText(text?: string | null): string | null {
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  return match[0].replace(/[),.;!?\]}،؛]+$/u, "");
}

export function classifyVideoUrl(raw: string): VideoPlatform | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || !parsed.hostname) return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
    const known = PLATFORM_HOSTS.find(([, domains]) =>
      domains.some((domain) => host === domain || host.endsWith(`.${domain}`)),
    );
    return known?.[0] ?? "منصة أخرى";
  } catch {
    return null;
  }
}

export function getPlatformGlyph(platform: VideoPlatform | null): string {
  switch (platform?.toLowerCase()) {
    case "youtube": return "play-circle";
    case "tiktok": return "music-note";
    case "instagram": return "camera-outline";
    case "facebook": return "facebook";
    case "x":
    case "twitter": return "alpha-x-circle";
    case "twitch": return "twitch";
    default: return "link-variant";
  }
}
