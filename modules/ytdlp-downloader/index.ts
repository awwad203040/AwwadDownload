import { requireOptionalNativeModule } from "expo-modules-core";

export type NativeInspectResult = {
  title: string;
  duration: number;
  thumbnail: string;
  uploader: string;
  extractor: string;
  resolvedUrl: string;
  heights: number[];
};

export type NativeDownloadResult = {
  filePath: string;
  filename: string;
  extension: string;
  size: number;
};

export type NativeDownloadProgressEvent = {
  processId: string;
  progress: number;
  etaSeconds: number;
  line: string;
};

export type NativeUpdateResult = {
  status: string;
  version: string;
};

export type SocialAuthPlatform = "instagram" | "youtube" | "tiktok" | "facebook" | "x";

export type ConnectedPlatformsMap = Partial<Record<SocialAuthPlatform, boolean>>;

type NativeYtdlpModule = {
  getEngineVersion(): Promise<string>;
  updateEngine(channel: string): Promise<NativeUpdateResult>;
  inspectVideo(url: string): Promise<NativeInspectResult>;
  downloadVideo(url: string, quality: string, outputDir: string, processId: string): Promise<NativeDownloadResult>;
  cancelDownload(processId: string): Promise<boolean>;
  getClipboardText(): Promise<string>;
  getConnectedPlatforms(): Promise<ConnectedPlatformsMap>;
  openPlatformLogin(platform: SocialAuthPlatform): Promise<ConnectedPlatformsMap>;
  disconnectPlatform(platform: SocialAuthPlatform): Promise<ConnectedPlatformsMap>;
  addListener?(eventName: string, listener: (event: NativeDownloadProgressEvent) => void): { remove(): void };
};

export const YtdlpDownloader = requireOptionalNativeModule<NativeYtdlpModule>("YtdlpDownloader");
