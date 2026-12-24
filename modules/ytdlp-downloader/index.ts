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

type NativeYtdlpModule = {
  getEngineVersion(): Promise<string>;
  updateEngine(channel: string): Promise<NativeUpdateResult>;
  inspectVideo(url: string): Promise<NativeInspectResult>;
  downloadVideo(url: string, quality: string, outputDir: string, processId: string): Promise<NativeDownloadResult>;
  cancelDownload(processId: string): Promise<boolean>;
  getClipboardText(): Promise<string>;
  addListener?(eventName: string, listener: (event: NativeDownloadProgressEvent) => void): { remove(): void };
};

export const YtdlpDownloader = requireOptionalNativeModule<NativeYtdlpModule>("YtdlpDownloader");
