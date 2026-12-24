export type VideoPlatform =
  | "YouTube" | "Instagram" | "Facebook" | "Messenger" | "X" | "TikTok" | "Threads"
  | "Vimeo" | "Reddit" | "Dailymotion" | "Twitch" | "Bilibili"
  | "Pinterest" | "Snapchat" | "LinkedIn" | "Tumblr" | "VK" | "منصة أخرى" | "الجهاز";

type KnownPlatform = Exclude<VideoPlatform, "منصة أخرى" | "الجهاز">;

const PLATFORM_HOSTS: Record<KnownPlatform, string[]> = {
  YouTube: ["youtube.com", "youtu.be", "youtube-nocookie.com"],
  Instagram: ["instagram.com", "instagr.am"],
  Facebook: ["facebook.com", "fb.watch", "fb.com"],
  Messenger: ["messenger.com", "m.me"],
  X: ["x.com", "twitter.com", "t.co"],
  TikTok: ["tiktok.com", "douyin.com"],
  Threads: ["threads.net"],
  Vimeo: ["vimeo.com"],
  Reddit: ["reddit.com", "redd.it"],
  Dailymotion: ["dailymotion.com", "dai.ly"],
  Twitch: ["twitch.tv"],
  Bilibili: ["bilibili.com", "b23.tv"],
  Pinterest: ["pinterest.com", "pin.it"],
  Snapchat: ["snapchat.com"],
  LinkedIn: ["linkedin.com"],
  Tumblr: ["tumblr.com"],
  VK: ["vk.com", "vk.ru"],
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
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (
      host.includes(":") ||
      /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) ||
      host === "localhost" ||
      /\.(?:localhost|local|internal|lan|home|test)$/.test(host)
    ) return null;
    return (Object.entries(PLATFORM_HOSTS) as [VideoPlatform, string[]][]).find(
      ([, domains]) => domains.some((domain) => host === domain || host.endsWith(`.${domain}`)),
    )?.[0] ?? "منصة أخرى";
  } catch {
    return null;
  }
}

export function getPlatformGlyph(platform: VideoPlatform | null): string {
  switch (platform) {
    case "YouTube": return "play-circle";
    case "Instagram": return "camera-outline";
    case "Facebook": return "facebook";
    case "Messenger": return "facebook-messenger";
    case "الجهاز": return "folder-download-outline";
    case "X": return "alpha-x-circle";
    case "TikTok": return "music-note";
    case "Reddit": return "reddit";
    case "Vimeo": return "vimeo";
    case "Twitch": return "twitch";
    case "Pinterest": return "pinterest";
    case "Snapchat": return "snapchat";
    case "LinkedIn": return "linkedin";
    case "VK": return "vk";
    default: return "link-variant";
  }
}
