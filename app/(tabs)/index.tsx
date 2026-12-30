import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { Image } from "expo-image";
import * as Linking from "expo-linking";
import * as MediaLibrary from "expo-media-library/legacy";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useShareIntentContext } from "expo-share-intent";
import * as Updates from "expo-updates";
import { AdBanner } from "@/components/ad-banner";
import { ScreenContainer } from "@/components/screen-container";
import { ActivationGateCard } from "@/components/activation-gate-card";
import {
  fetchBroadcasts,
  fetchDeviceActivationStatus,
  fetchDeviceConversation,
  fetchRemoteAppControlConfig,
  getCachedAppControlConfig,
  LIVE_CONTROL_API_BASE_URL,
  loadAppControlConfig,
  loadCachedActivationState,
  subscribeAppControlConfig,
  trackAdClick,
} from "@/lib/app-control";
import { currentBundleLabel, stageAvailableUpdateSilently } from "@/lib/app-update";
import {
  getOrCreateDeviceId,
  notifyForNewAdminReplies,
  notifyForNewBroadcasts,
  registerAnonymousDevice,
} from "@/lib/device-identity";
import { addDownload, loadDownloadHistory, updateDownload, type DownloadRecord } from "@/lib/download-history";
import { classifyDirectFileUrl, downloadDirectFile, type DirectDownloadHandle, type DirectFileInfo } from "@/lib/direct-file";
import { saveVideoToGalleryIfRequested } from "@/lib/local-gallery";
import { copyVideoIntoApp } from "@/lib/local-import";
import { classifyVideoUrl, extractUrlFromText, getPlatformGlyph, type VideoPlatform } from "@/lib/share-url";
import {
  authorizeSocialPlatform,
  cancelSocialDownload,
  disconnectSocialPlatform,
  downloadSocialVideo,
  formatDuration,
  formatFileSize,
  getConnectedSocialPlatforms,
  getDownloaderEngineVersion,
  inspectSocialVideo,
  inspectSocialVideoFast,
  isAudioQuality,
  isOnDeviceDownloaderAvailable,
  platformToAuthKey,
  qualityDisplayLabel,
  readDeviceClipboard,
  updateDownloaderEngine,
  type InspectedVideo,
  type QualityId,
} from "@/lib/video-downloader";
import type { ConnectedPlatformsMap, SocialAuthPlatform } from "@/modules/ytdlp-downloader";
import type {
  AppControlConfig,
  BroadcastMessage,
  PublicActivationState,
  SupportedPlatformKey,
} from "@/shared/app-control";
import {
  BLOCKED_CONTENT_BUTTON_LABEL,
  BLOCKED_CONTENT_CARD_TITLE,
  checkContentSafety,
  INAPPROPRIATE_CONTENT_MESSAGE,
  isContentSafetyBlockedError,
} from "@/shared/content-safety";
import { evaluateVideoPolicy, isVideoPolicyBlockedError } from "@/shared/video-policy";

const C = {
  ink: "#152F35",
  muted: "#6F8180",
  paper: "#F6F7F4",
  white: "#FFFFFF",
  line: "#E4EBE6",
  green: "#15866D",
  greenDark: "#0F6656",
  mint: "#DFF4EA",
  danger: "#A63F37",
  dangerBg: "#FCEBE8",
  deep: "#123D3A",
};

const AUTO_GALLERY_KEY = "awadload.auto-gallery.v1";
const AUTO_SHARE_DL_KEY = "awadload.auto-share-dl.v1";

const FEATURED_PLATFORMS: { key: SupportedPlatformKey; name: string; icon: string }[] = [
  { key: "YouTube", name: "YouTube", icon: "play-circle" },
  { key: "TikTok", name: "TikTok", icon: "music-note" },
  { key: "Instagram", name: "Instagram", icon: "camera-outline" },
  { key: "Facebook", name: "Facebook", icon: "facebook" },
  { key: "X", name: "X", icon: "alpha-x-circle" },
];

const AUTH_PLATFORMS: { key: SocialAuthPlatform; platformKey: SupportedPlatformKey; label: string; icon: string }[] = [
  { key: "instagram", platformKey: "Instagram", label: "Instagram", icon: "camera-outline" },
  { key: "youtube", platformKey: "YouTube", label: "YouTube", icon: "play-circle" },
  { key: "tiktok", platformKey: "TikTok", label: "TikTok", icon: "music-note" },
  { key: "facebook", platformKey: "Facebook", label: "Facebook", icon: "facebook" },
  { key: "x", platformKey: "X", label: "X", icon: "alpha-x-circle" },
];

function PlatformPill({ platform }: { platform: VideoPlatform | null }) {
  if (!platform) return null;
  return (
    <View style={s.platformPill}>
      <MaterialCommunityIcons name={getPlatformGlyph(platform) as never} size={13} color={C.greenDark} />
      <Text style={s.platformText}>{platform}</Text>
      <View style={s.platformDot} />
      <Text style={s.platformText}>جاهز</Text>
    </View>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ incomingUrl?: string }>();
  const linkingUrl = Linking.useURL();
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();

  const [url, setUrl] = useState("");
  const [inspected, setInspected] = useState<InspectedVideo | null>(null);
  const [directFile, setDirectFile] = useState<DirectFileInfo | null>(null);
  const [selectedQuality, setSelectedQuality] = useState<QualityId>("best");
  const [busy, setBusy] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [updatingEngine, setUpdatingEngine] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusText, setStatusText] = useState("");
  const [errorText, setErrorText] = useState("");
  const [engineVersion, setEngineVersion] = useState("");
  const [saveToGallery, setSaveToGallery] = useState(true);
  const [autoDownloadOnShare, setAutoDownloadOnShare] = useState(false);
  const [connectedPlatforms, setConnectedPlatforms] = useState<ConnectedPlatformsMap>({});
  const [mediaPermGranted, setMediaPermGranted] = useState<boolean | null>(null);
  const [controlConfig, setControlConfig] = useState<AppControlConfig>(getCachedAppControlConfig);

  const [latestBroadcast, setLatestBroadcast] = useState<BroadcastMessage | null>(null);
  const [otaDownloading, setOtaDownloading] = useState(false);
  const [otaReady, setOtaReady] = useState(false);
  const [blockedContent, setBlockedContent] = useState(false);
  const [policyBlockedReason, setPolicyBlockedReason] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [activationState, setActivationState] = useState<PublicActivationState | null>(null);

  const lastHandledExternalUrl = useRef("");
  const operationLock = useRef(false);
  const activeProcessId = useRef<string | null>(null);
  const directDownloadHandle = useRef<DirectDownloadHandle | null>(null);
  const lastActivationOkAt = useRef(0);

  const detectedPlatform = useMemo(() => classifyVideoUrl(url.trim()), [url]);
  const nativeAvailable = isOnDeviceDownloaderAvailable();

  const refreshActivationStatus = useCallback(async (explicitDevId?: string) => {
    const devId = explicitDevId || deviceId || (await getOrCreateDeviceId());
    if (devId && !deviceId) setDeviceId(devId);
    const res = await fetchDeviceActivationStatus(devId);
    if (res.state) {
      setActivationState(res.state);
      lastActivationOkAt.current = res.state.activated ? Date.now() : 0;
    }
    return res;
  }, [deviceId]);

  const ensureDownloadActivated = useCallback(async (): Promise<boolean> => {
    if (!controlConfig.activationGate?.enabled) return true;
    // Start download immediately if this device was recently verified as activated; refresh in background.
    if (activationState?.activated && Date.now() - lastActivationOkAt.current < 30_000) {
      void refreshActivationStatus();
      return true;
    }
    const res = await refreshActivationStatus();
    if (!res.enabled) return true;
    if (res.state?.activated) return true;
    setErrorText(
      res.state?.status === "blocked"
        ? "تم إيقاف هذا الجهاز من التحميل بواسطة الإدارة."
        : res.message || "يجب تسجيل رقم هاتفك والتفعيل عبر واتساب قبل التحميل.",
    );
    setStatusText("");
    return false;
  }, [activationState?.activated, controlConfig.activationGate?.enabled, refreshActivationStatus]);

  useEffect(() => {
    const unsub = subscribeAppControlConfig((cfg) => setControlConfig(cfg));
    void loadAppControlConfig().then(() => fetchRemoteAppControlConfig());
    void loadDownloadHistory();
    void getDownloaderEngineVersion().then((v) => { if (v) setEngineVersion(v); });
    void getConnectedSocialPlatforms().then((map) => setConnectedPlatforms(map));
    void MediaLibrary.getPermissionsAsync().then((res) => setMediaPermGranted(res.granted)).catch(() => undefined);
    void AsyncStorage.multiGet([AUTO_GALLERY_KEY, AUTO_SHARE_DL_KEY]).then((entries) => {
      const map = Object.fromEntries(entries);
      if (map[AUTO_GALLERY_KEY] === "no") setSaveToGallery(false);
      if (map[AUTO_SHARE_DL_KEY] === "yes") setAutoDownloadOnShare(true);
    }).catch(() => undefined);

    const syncDeviceAndNotices = () => {
      void registerAnonymousDevice().then(async (devId) => {
        setDeviceId(devId);
        const cachedAct = await loadCachedActivationState(devId);
        if (cachedAct) setActivationState(cachedAct);
        const [bcs, conv, act] = await Promise.all([
          fetchBroadcasts(),
          fetchDeviceConversation(devId),
          fetchDeviceActivationStatus(devId),
        ]);
        if (act.state) setActivationState(act.state);
        if (bcs.length > 0) {
          setLatestBroadcast(bcs[0]);
          void notifyForNewBroadcasts(bcs);
        }
        if (conv) {
          void notifyForNewAdminReplies(conv.messages);
        }
      });
    };
    syncDeviceAndNotices();

    let lastOtaCheckAt = 0;
    let pendingOtaReload = false;
    const OTA_AUTO_RELOAD_KEY = "awadload.ota-auto-reload-at.v1";

    const tryApplyReload = async () => {
      if (operationLock.current || AppState.currentState !== "active") {
        pendingOtaReload = true;
        return;
      }
      try {
        const prevRaw = await AsyncStorage.getItem(OTA_AUTO_RELOAD_KEY);
        const prevAt = Number(prevRaw || "0");
        if (prevAt > 0 && Date.now() - prevAt < 20_000) return;
        pendingOtaReload = false;
        await AsyncStorage.setItem(OTA_AUTO_RELOAD_KEY, String(Date.now()));
        await Updates.reloadAsync();
      } catch {
        // Keep top update banner visible for manual tap if auto-reload fails
      }
    };

    const checkOtaSilently = () => {
      if (Platform.OS === "web" || __DEV__) return;
      if (pendingOtaReload) {
        void tryApplyReload();
        return;
      }
      const now = Date.now();
      if (now - lastOtaCheckAt < 10_000) return;
      lastOtaCheckAt = now;
      void stageAvailableUpdateSilently(
        Updates,
        () => setOtaDownloading(true),
        (msg) => {
          setOtaDownloading(false);
          void fetch(`${LIVE_CONTROL_API_BASE_URL}/api/client-log`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tag: "ota", step: "fetch-fail", msg }),
          }).catch(() => undefined);
        },
      ).then(async (outcome) => {
        setOtaDownloading(false);
        if (outcome !== "ready") return;
        setOtaReady(true);
        await tryApplyReload();
      });
    };

    const otaTimer = setTimeout(checkOtaSilently, 250);
    const adPollTimer = setInterval(() => {
      if (AppState.currentState === "active") {
        void fetchRemoteAppControlConfig();
        syncDeviceAndNotices();
      }
    }, 30_000);

    const appStateSub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        void fetchRemoteAppControlConfig();
        syncDeviceAndNotices();
        checkOtaSilently();
      }
    });

    return () => {
      unsub();
      clearTimeout(otaTimer);
      clearInterval(adPollTimer);
      appStateSub.remove();
    };
  }, []);

  const toggleGalleryPref = (value: boolean) => {
    setSaveToGallery(value);
    void AsyncStorage.setItem(AUTO_GALLERY_KEY, value ? "yes" : "no").catch(() => undefined);
  };

  const toggleAutoSharePref = (value: boolean) => {
    setAutoDownloadOnShare(value);
    void AsyncStorage.setItem(AUTO_SHARE_DL_KEY, value ? "yes" : "no").catch(() => undefined);
  };

  const startSocialDownload = useCallback(async (video: InspectedVideo, quality: QualityId, sourceUrl: string) => {
    if (operationLock.current) return;
    if (!nativeAvailable) {
      setErrorText("التحميل المباشر من المنصات يعمل داخل تطبيق Android المثبت (APK).");
      return;
    }

    if (!(await ensureDownloadActivated())) {
      return;
    }

    const isAudio = isAudioQuality(quality);
    const dlPolicy = evaluateVideoPolicy(
      {
        url: sourceUrl,
        resolvedUrl: video.resolvedUrl || sourceUrl,
        uploaderUrl: video.uploaderUrl,
        title: video.title,
        uploader: video.uploader,
        duration: video.duration,
        requestedFormat: isAudio ? "audio" : "video",
        stage: "full",
      },
      controlConfig.videoPolicy,
    );
    if (!dlPolicy.allowed) {
      setPolicyBlockedReason(dlPolicy.reason || "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا.");
      setErrorText(dlPolicy.reason || "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا.");
      setStatusText("");
      return;
    }

    const directory = FileSystem.documentDirectory;
    if (!directory) {
      setErrorText("تعذّر الوصول إلى مساحة التخزين الداخلية للتطبيق.");
      return;
    }

    operationLock.current = true;
    const processId = `dl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    activeProcessId.current = processId;
    setBusy(true);
    setDownloading(true);
    setProgress(2);
    setErrorText("");
    setPolicyBlockedReason("");
    setStatusText(isAudio ? "جارٍ بدء جلب الصوت بسرعة…" : "جارٍ بدء تحميل الفيديو بسرعة…");

    const recordId = processId;
    const initialRecord: DownloadRecord = {
      id: recordId,
      title: video.title,
      sourceUrl,
      platform: video.platform,
      quality: qualityDisplayLabel(quality),
      createdAt: new Date().toISOString(),
      state: "downloading",
      progress: 0,
      mediaKind: isAudio ? "audio" : "video",
      thumbnail: video.thumbnail || undefined,
    };
    await addDownload(initialRecord);

    try {
      const result = await downloadSocialVideo({
        url: video.resolvedUrl || sourceUrl,
        quality,
        outputDir: directory,
        processId,
        onProgress: (pct, eta, line) => {
          const lowerLine = (line || "").toLowerCase();
          if (lowerLine.includes("[extractaudio]") || lowerLine.includes("destination:") && lowerLine.includes(".mp3")) {
            setProgress(97);
            setStatusText("جارٍ تحويل الصوت السريع إلى MP3…");
            return;
          }
          if (lowerLine.includes("[merger]") || lowerLine.includes("merging formats")) {
            setProgress(97);
            setStatusText("جارٍ دمج الفيديو والصوت…");
            return;
          }
          const rounded = Math.max(2, Math.min(99, Math.round(pct)));
          setProgress(rounded);
          const etaLabel = eta > 0 && Number.isFinite(eta) ? ` · متبقي ${Math.ceil(eta)}ث` : "";
          setStatusText(`يجري التحميل… ${rounded}%${etaLabel}`);
        },
      });

      let mediaAssetId: string | undefined;
      let galleryNote = " حُفظ في سجل التطبيق.";
      if (!result.isAudio && saveToGallery) {
        setStatusText("يجري حفظ نسخة في معرض الهاتف…");
        const galleryResult = await saveVideoToGalleryIfRequested(result.filePath, true, MediaLibrary);
        mediaAssetId = galleryResult.mediaAssetId;
        galleryNote = galleryResult.note;
      } else if (result.isAudio) {
        galleryNote = " حُفظ الملف الصوتي في سجل التطبيق.";
      }

      await updateDownload(recordId, {
        state: "completed",
        progress: 100,
        localUri: result.filePath,
        mediaAssetId,
        mediaKind: result.isAudio ? "audio" : "video",
      });

      setProgress(100);
      const sizeStr = formatFileSize(result.size);
      setStatusText(`اكتمل التحميل${sizeStr ? ` (${sizeStr})` : ""}!${galleryNote}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "تعذّر إكمال التحميل.";
      await updateDownload(recordId, { state: "failed", error: message });
      setErrorText(message);
      setStatusText("");
    } finally {
      activeProcessId.current = null;
      operationLock.current = false;
      setBusy(false);
      setDownloading(false);
    }
  }, [controlConfig.videoPolicy, ensureDownloadActivated, nativeAvailable, saveToGallery]);

  const inspectUrl = useCallback(async (rawInput: string, autoStartIfEnabled = false, shareTitle = "") => {
    const extracted = extractUrlFromText(rawInput) || rawInput.trim();
    if (!extracted) {
      setErrorText("الصق رابط الفيديو أو شاركه من تطبيق السوشيال ميديا أولًا.");
      return;
    }

    const safetyCheck = checkContentSafety({
      url: extracted,
      shareText: rawInput,
      title: shareTitle,
    });
    if (safetyCheck.blocked) {
      setUrl(extracted);
      setInspected(null);
      setDirectFile(null);
      setBlockedContent(true);
      setPolicyBlockedReason("");
      setErrorText(INAPPROPRIATE_CONTENT_MESSAGE);
      setStatusText("");
      return;
    }

    const initialPolicy = evaluateVideoPolicy(
      {
        url: extracted,
        shareText: rawInput,
        title: shareTitle,
        stage: shareTitle ? "full" : "url_only",
      },
      controlConfig.videoPolicy,
    );
    if (!initialPolicy.allowed) {
      setUrl(extracted);
      setInspected(null);
      setDirectFile(null);
      setBlockedContent(false);
      setPolicyBlockedReason(initialPolicy.reason || "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا.");
      setErrorText(initialPolicy.reason || "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا.");
      setStatusText("");
      return;
    }

    const platform = classifyVideoUrl(extracted);
    if (!platform) {
      setBlockedContent(false);
      setPolicyBlockedReason("");
      setErrorText("أدخل رابط HTTPS صالحًا من YouTube أو TikTok أو Instagram أو Facebook أو X أو أي منصة فيديو.");
      setStatusText("");
      return;
    }

    if (
      (platform === "YouTube" || platform === "TikTok" || platform === "Instagram" || platform === "Facebook" || platform === "X") &&
      controlConfig.enabledPlatforms[platform] === false
    ) {
      setBlockedContent(false);
      setPolicyBlockedReason("");
      setErrorText(`تم إيقاف التحميل من ${platform} مؤقتًا بواسطة إدارة التطبيق.`);
      setStatusText("");
      return;
    }

    if (controlConfig.videoPolicy.enabled && !controlConfig.videoPolicy.allowVideo && !controlConfig.videoPolicy.allowAudio) {
      setUrl(extracted);
      setInspected(null);
      setDirectFile(null);
      setBlockedContent(false);
      const msg = "تم إيقاف التحميل مؤقتًا من إدارة التطبيق.";
      setPolicyBlockedReason(msg);
      setErrorText(msg);
      setStatusText("");
      return;
    }

    setUrl(extracted);
    setErrorText("");
    setBlockedContent(false);
    setPolicyBlockedReason("");
    setInspected(null);
    setDirectFile(null);

    const direct = classifyDirectFileUrl(extracted);
    if (direct.ok) {
      const directPolicy = evaluateVideoPolicy(
        {
          url: extracted,
          title: direct.info.title,
          filename: direct.info.title,
          requestedFormat: "video",
          stage: "full",
        },
        controlConfig.videoPolicy,
      );
      if (!directPolicy.allowed) {
        setPolicyBlockedReason(directPolicy.reason || "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا.");
        setErrorText(directPolicy.reason || "تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا.");
        return;
      }
      setDirectFile(direct.info);
      setStatusText("تم التعرّف على رابط ملف فيديو مباشر. اضغط «تنزيل الملف المباشر» للحفظ.");
      return;
    }

    if (!nativeAvailable) {
      setErrorText("التحميل من المنصات يعمل على جهاز Android داخل تطبيق APK المثبت.");
      return;
    }

    if (operationLock.current) return;
    operationLock.current = true;
    setBusy(true);
    setInspecting(true);
    setStatusText(`يجري تجهيز رابط ${platform} بسرعة وفحص ملاءمته…`);

    try {
      const video = await inspectSocialVideoFast(extracted, controlConfig.videoPolicy);
      const defaultQ: QualityId =
        controlConfig.videoPolicy.enabled && !controlConfig.videoPolicy.allowVideo && controlConfig.videoPolicy.allowAudio
          ? "audio-mp3"
          : "best";
      setInspected(video);
      setSelectedQuality(defaultQ);
      setStatusText("جاهز للتحميل فورًا! اختر الجودة ثم اضغط «تحميل».");
      operationLock.current = false;
      setBusy(false);
      setInspecting(false);

      if (autoStartIfEnabled && autoDownloadOnShare) {
        void startSocialDownload(video, defaultQ, video.resolvedUrl || extracted);
      }
    } catch (error) {
      operationLock.current = false;
      setBusy(false);
      setInspecting(false);
      if (isContentSafetyBlockedError(error)) {
        setInspected(null);
        setDirectFile(null);
        setBlockedContent(true);
        setPolicyBlockedReason("");
      } else if (isVideoPolicyBlockedError(error)) {
        setInspected(null);
        setDirectFile(null);
        setBlockedContent(false);
        setPolicyBlockedReason(error.message);
      }
      setErrorText(error instanceof Error ? error.message : "تعذّر فحص الرابط. تأكد أن الفيديو عام ثم حاول مجددًا.");
      setStatusText("");
    }
  }, [autoDownloadOnShare, controlConfig.enabledPlatforms, controlConfig.videoPolicy, nativeAvailable, startSocialDownload]);

  const handleDeepInspect = useCallback(async () => {
    const targetUrl = inspected?.resolvedUrl || url.trim();
    if (!targetUrl || operationLock.current || !nativeAvailable) return;
    operationLock.current = true;
    setBusy(true);
    setInspecting(true);
    setErrorText("");
    setBlockedContent(false);
    setPolicyBlockedReason("");
    setStatusText("يجري فحص جميع الجودات الدقيقة من المحرك المحلي…");
    try {
      const detailed = await inspectSocialVideo(targetUrl, controlConfig.videoPolicy);
      setInspected(detailed);
      setStatusText("تم تحديث جميع الجودات المتاحة للفيديو!");
    } catch (error) {
      if (isContentSafetyBlockedError(error)) {
        setInspected(null);
        setDirectFile(null);
        setBlockedContent(true);
        setPolicyBlockedReason("");
      } else if (isVideoPolicyBlockedError(error)) {
        setInspected(null);
        setDirectFile(null);
        setBlockedContent(false);
        setPolicyBlockedReason(error.message);
      }
      setErrorText(error instanceof Error ? error.message : "تعذّر فحص الجودات الدقيقة.");
      setStatusText("");
    } finally {
      operationLock.current = false;
      setBusy(false);
      setInspecting(false);
    }
  }, [controlConfig.videoPolicy, inspected?.resolvedUrl, nativeAvailable, url]);

  useEffect(() => {
    if (!hasShareIntent) return;
    const rawShareText = shareIntent.text || "";
    const shareTitle = shareIntent.meta?.title || "";
    const sharedUrl = shareIntent.webUrl || extractUrlFromText(rawShareText);
    resetShareIntent();

    const preCheck = checkContentSafety({
      url: sharedUrl || "",
      shareText: rawShareText,
      title: shareTitle,
    });
    if (preCheck.blocked) {
      void Promise.resolve().then(() => {
        if (sharedUrl) setUrl(sharedUrl);
        setInspected(null);
        setDirectFile(null);
        setBlockedContent(true);
        setErrorText(INAPPROPRIATE_CONTENT_MESSAGE);
        setStatusText("");
      });
      return;
    }

    if (!sharedUrl) {
      void Promise.resolve().then(() => {
        setErrorText("لم نعثر على رابط فيديو في المحتوى الذي تمت مشاركته.");
      });
      return;
    }
    if (sharedUrl === lastHandledExternalUrl.current) return;
    lastHandledExternalUrl.current = sharedUrl;
    void inspectUrl(sharedUrl, true, shareTitle);
  }, [hasShareIntent, shareIntent.webUrl, shareIntent.text, shareIntent.meta?.title, resetShareIntent, inspectUrl]);

  useEffect(() => {
    const candidate = typeof params.incomingUrl === "string"
      ? params.incomingUrl
      : linkingUrl && /^https?:\/\//i.test(linkingUrl)
        ? linkingUrl
        : "";
    if (!candidate) return;
    const extracted = extractUrlFromText(candidate) || candidate;
    if (!extracted || extracted === lastHandledExternalUrl.current) return;
    lastHandledExternalUrl.current = extracted;
    void inspectUrl(extracted, true);
  }, [params.incomingUrl, linkingUrl, inspectUrl]);

  const handlePaste = useCallback(async () => {
    const clip = await readDeviceClipboard();
    const extracted = extractUrlFromText(clip) || clip.trim();
    if (!extracted) {
      setErrorText("الحافظة فارغة أو لا تحتوي على رابط.");
      return;
    }
    void inspectUrl(extracted, false);
  }, [inspectUrl]);

  const handleDownloadDirectFile = useCallback(async () => {
    if (!directFile || operationLock.current) return;
    if (!(await ensureDownloadActivated())) {
      return;
    }
    const directPolicy = evaluateVideoPolicy(
      {
        url: directFile.url,
        title: directFile.title,
        filename: directFile.title,
        requestedFormat: "video",
        stage: "full",
      },
      controlConfig.videoPolicy,
    );
    if (!directPolicy.allowed) {
      setDirectFile(null);
      setPolicyBlockedReason(directPolicy.reason || "تحميل هذا الفيديو غير مسموح به حاليًا.");
      setErrorText(directPolicy.reason || "تحميل هذا الفيديو غير مسموح به حاليًا.");
      setStatusText("");
      return;
    }
    operationLock.current = true;
    setBusy(true);
    setDownloading(true);
    setProgress(0);
    setErrorText("");
    setStatusText("يجري تنزيل الملف المباشر إلى جهازك…");

    let targetUri: string | null = null;
    let createdMediaAssetId: string | undefined;
    try {
      const handle = downloadDirectFile(directFile, FileSystem, {
        onProgress: ({ ratio, written }) => {
          const pct = ratio === null ? 0 : Math.round(ratio * 100);
          setProgress(pct);
          setStatusText(
            ratio === null
              ? `يجري التنزيل… (${Math.max(1, Math.round(written / 1048576))} MB)`
              : `يجري التنزيل… ${pct}%`,
          );
        },
      });
      directDownloadHandle.current = handle;
      const downloaded = await handle.promise;
      targetUri = downloaded.uri;
      setProgress(100);

      let galleryNote = " حُفظ في السجل.";
      if (saveToGallery) {
        const galleryResult = await saveVideoToGalleryIfRequested(targetUri, true, MediaLibrary);
        createdMediaAssetId = galleryResult.mediaAssetId;
        galleryNote = galleryResult.note;
      }

      await addDownload({
        id: downloaded.id,
        title: directFile.title,
        sourceUrl: directFile.url,
        platform: "الجهاز",
        quality: "ملف مباشر",
        createdAt: new Date().toISOString(),
        state: "completed",
        progress: 100,
        localUri: targetUri,
        mediaAssetId: createdMediaAssetId,
        mediaKind: "video",
      });
      setStatusText(`تم تنزيل الملف بنجاح!${galleryNote}`);
    } catch (error) {
      if (createdMediaAssetId) await MediaLibrary.deleteAssetsAsync([createdMediaAssetId]).catch(() => undefined);
      if (targetUri) await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => undefined);
      setErrorText(error instanceof Error ? error.message : "تعذّر تنزيل الملف المباشر.");
      setStatusText("");
    } finally {
      directDownloadHandle.current = null;
      operationLock.current = false;
      setBusy(false);
      setDownloading(false);
    }
  }, [controlConfig.videoPolicy, directFile, ensureDownloadActivated, saveToGallery]);

  const handleCancel = useCallback(() => {
    setStatusText("يجري إلغاء التحميل…");
    if (activeProcessId.current) {
      void cancelSocialDownload(activeProcessId.current);
    }
    void directDownloadHandle.current?.cancel();
  }, []);

  const handleImportLocal = useCallback(async () => {
    if (operationLock.current) return;
    if (!(await ensureDownloadActivated())) {
      return;
    }
    operationLock.current = true;
    setBusy(true);
    setErrorText("");
    setStatusText("اختر فيديو محفوظًا من هاتفك…");
    let targetUri: string | null = null;
    let createdMediaAssetId: string | undefined;
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: "video/*", multiple: false, copyToCacheDirectory: true });
      if (result.canceled) {
        setStatusText("تم إلغاء الاختيار.");
        return;
      }
      const asset = result.assets[0];
      if (!asset) throw new Error("لم يُرجع منتقي الملفات ملفًا صالحًا.");
      const fileSafety = checkContentSafety({ filename: asset.name, url: asset.uri });
      if (fileSafety.blocked) {
        setInspected(null);
        setDirectFile(null);
        setBlockedContent(true);
        setErrorText(INAPPROPRIATE_CONTENT_MESSAGE);
        setStatusText("");
        return;
      }
      const imported = await copyVideoIntoApp(
        { uri: asset.uri, name: asset.name, mimeType: asset.mimeType, size: asset.size },
        FileSystem,
        undefined,
        controlConfig.videoPolicy,
      );
      targetUri = imported.uri;

      const galleryResult = await saveVideoToGalleryIfRequested(targetUri, saveToGallery, MediaLibrary);
      createdMediaAssetId = galleryResult.mediaAssetId;
      const title = asset.name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").trim().slice(0, 120) || "فيديو مستورد";
      await addDownload({
        id: imported.id,
        title,
        sourceUrl: "local-import",
        platform: "الجهاز",
        quality: "الملف الأصلي",
        createdAt: new Date().toISOString(),
        state: "completed",
        progress: 100,
        localUri: targetUri,
        mediaAssetId: createdMediaAssetId,
        mediaKind: "video",
      });
      setStatusText(`تم استيراد الفيديو بنجاح.${galleryResult.note}`);
    } catch (error) {
      if (createdMediaAssetId) await MediaLibrary.deleteAssetsAsync([createdMediaAssetId]).catch(() => undefined);
      if (targetUri) await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => undefined);
      if (isVideoPolicyBlockedError(error)) {
        setPolicyBlockedReason(error.message);
      }
      if (isContentSafetyBlockedError(error)) {
        setInspected(null);
        setDirectFile(null);
        setBlockedContent(true);
        setErrorText(INAPPROPRIATE_CONTENT_MESSAGE);
      } else {
        setErrorText(error instanceof Error ? error.message : "تعذّر استيراد الفيديو.");
      }
      setStatusText("");
    } finally {
      operationLock.current = false;
      setBusy(false);
    }
  }, [controlConfig.videoPolicy, ensureDownloadActivated, saveToGallery]);

  const handleUpdateEngine = useCallback(async () => {
    if (updatingEngine || busy) return;
    setUpdatingEngine(true);
    setErrorText("");
    setStatusText("يجري تحديث محرك التحميل (yt-dlp) داخل التطبيق…");
    try {
      const res = await updateDownloaderEngine("stable");
      if (res.version) setEngineVersion(res.version);
      const msg = res.status === "ALREADY_UP_TO_DATE"
        ? `محرك التحميل محدّث بالفعل${res.version ? ` (${res.version})` : ""}.`
        : `تم تحديث محرك التحميل بنجاح${res.version ? ` إلى ${res.version}` : ""}!`;
      setStatusText(msg);
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : "تعذّر تحديث محرك التحميل.");
      setStatusText("");
    } finally {
      setUpdatingEngine(false);
    }
  }, [busy, updatingEngine]);

  const handleConnectPlatform = useCallback(async (platformKey: SocialAuthPlatform, label: string) => {
    if (busy) return;
    setErrorText("");
    try {
      const map = await authorizeSocialPlatform(platformKey);
      setConnectedPlatforms(map);
      if (map[platformKey]) {
        setStatusText(`تم منح الصلاحية وربط حساب ${label} بنجاح ✓ جرّب الفحص أو التحميل الآن.`);
      }
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : `تعذّر فتح تسجيل الدخول لـ ${label}.`);
    }
  }, [busy]);

  const handleDisconnectPlatform = useCallback(async (platformKey: SocialAuthPlatform, label: string) => {
    try {
      const map = await disconnectSocialPlatform(platformKey);
      setConnectedPlatforms(map);
      setStatusText(`تم فصل جلسة ${label}.`);
    } catch {
      // Ignore
    }
  }, []);

  const handleRequestMediaPermission = useCallback(async () => {
    try {
      const res = await MediaLibrary.requestPermissionsAsync();
      setMediaPermGranted(res.granted);
      if (res.granted) {
        setStatusText("تم منح صلاحية حفظ الفيديوهات في معرض الهاتف ✓");
      } else if (!res.canAskAgain) {
        void Linking.openSettings();
      }
    } catch {
      void Linking.openSettings();
    }
  }, []);

  const handleReset = () => {
    setUrl("");
    setInspected(null);
    setDirectFile(null);
    setBlockedContent(false);
    setErrorText("");
    setStatusText("");
    setProgress(0);
  };

  const visiblePlatforms = FEATURED_PLATFORMS.filter((p) => controlConfig.enabledPlatforms[p.key] !== false);
  const visibleAuthPlatforms = AUTH_PLATFORMS.filter((p) => controlConfig.enabledPlatforms[p.platformKey] !== false);
  const activeCustomItems = controlConfig.customItems.filter((item) => item.isActive);

  return (
    <ScreenContainer edges={["top", "left", "right"]} style={{ backgroundColor: C.paper }}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {/* Compact Brand Header */}
        <View style={s.topline}>
          <View style={s.brandBlock}>
            <Image source={require("@/assets/images/icon.png")} style={s.logo} contentFit="cover" />
            <View>
              <Text style={s.brandName}>{controlConfig.brandName}</Text>
              <Text style={s.brandCaption} numberOfLines={1}>{controlConfig.brandCaption}</Text>
            </View>
          </View>
          <View style={s.headerRight}>
            <View style={s.secureBadge}>
              <MaterialCommunityIcons name="cellphone-arrow-down" size={13} color={C.greenDark} />
              <Text style={s.secureText}>على الهاتف</Text>
            </View>
          </View>
        </View>

        {/* Top OTA Update Banner (Always visible without scrolling) */}
        {otaDownloading && !otaReady && (
          <View style={s.otaPill}>
            <ActivityIndicator size="small" color={C.greenDark} />
            <Text style={s.otaPillText}>جارٍ تنزيل تحديث جديد للتطبيق تلقائيًا…</Text>
          </View>
        )}
        {otaReady && (
          <Pressable
            onPress={() => void Updates.reloadAsync().catch(() => undefined)}
            style={({ pressed }) => [s.otaPill, pressed && s.pressed]}
          >
            <MaterialCommunityIcons name="autorenew" size={16} color={C.greenDark} />
            <Text style={s.otaPillText}>يتوفر تحديث جديد جاهز — اضغط هنا لتفعيله الآن</Text>
          </Pressable>
        )}

        {/* Latest General Broadcast from Admin */}
        {!!latestBroadcast && (
          <Pressable
            onPress={() => router.push("/(tabs)/community" as never)}
            style={({ pressed }) => [s.noticeBanner, pressed && s.pressed]}
          >
            <MaterialCommunityIcons name="bullhorn-variant-outline" size={15} color="#92400E" />
            <Text style={s.noticeBannerText} numberOfLines={2}>
              {latestBroadcast.title}: {latestBroadcast.body}
            </Text>
          </Pressable>
        )}

        {/* Top Announcement Strip (Controlled from Admin Panel) */}
        {controlConfig.noticeEnabled && !!controlConfig.noticeText && (
          <View style={s.noticeBanner}>
            <MaterialCommunityIcons name="bell-ring-outline" size={15} color="#92400E" />
            <Text style={s.noticeBannerText}>{controlConfig.noticeText}</Text>
          </View>
        )}

        {/* Top Advertising Banner (Controlled from Admin Panel) */}
        {controlConfig.showAdsBanner && (
          <AdBanner
            ads={controlConfig.ads}
            placement="top"
            showSubmitButton
            onPressAd={(ad) => void trackAdClick(ad.id)}
          />
        )}

        {controlConfig.maintenanceMode ? (
          <View style={s.maintenanceCard}>
            <MaterialCommunityIcons name="wrench-clock-outline" size={34} color="#B45309" />
            <Text style={s.maintenanceTitle}>البرنامج في وضع الصيانة مؤقتًا</Text>
            <Text style={s.maintenanceText}>{controlConfig.maintenanceMessage}</Text>
          </View>
        ) : (
          <>
            {/* Compact Hero Strip + Active Platforms */}
            <View style={s.heroCompact}>
              <View style={s.heroTopRow}>
                <View style={s.livePill}>
                  <View style={s.liveDot} />
                  <Text style={s.livePillText} numberOfLines={1}>{controlConfig.heroBadge}</Text>
                </View>
              </View>
              <Text
                style={s.heroTitle}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {controlConfig.heroTitle}
              </Text>
              <View style={s.platformsRow}>
                {visiblePlatforms.map((p) => (
                  <View key={p.key} style={s.platformChip}>
                    <MaterialCommunityIcons name={p.icon as never} size={10} color={C.white} />
                    <Text style={s.platformChipText}>{p.name}</Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Compact URL Input + Primary Action */}
            <View style={[s.inputCard, !!errorText && s.inputCardError]}>
              <TextInput
                value={url}
                onChangeText={(value) => {
                  setUrl(value);
                  setBlockedContent(false);
                  setPolicyBlockedReason("");
                  setErrorText("");
                  setInspected(null);
                  setDirectFile(null);
                  setStatusText("");
                }}
                placeholder="الصق رابط الفيديو هنا (YouTube, TikTok, Instagram, FB, X)…"
                placeholderTextColor="#8B9B97"
                style={s.textInput}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                textAlign="right"
                returnKeyType="go"
                onSubmitEditing={() => void inspectUrl(url, false)}
              />
              <View style={s.inputBottom}>
                <PlatformPill platform={detectedPlatform} />
                <View style={s.inputActions}>
                  <Pressable disabled={busy} onPress={() => void handlePaste()} hitSlop={8} style={s.pasteChip}>
                    <MaterialCommunityIcons name="content-paste" size={13} color={C.greenDark} />
                    <Text style={s.pasteText}>لصق وفحص</Text>
                  </Pressable>
                  {!!url && (
                    <Pressable disabled={busy} onPress={handleReset} hitSlop={8} style={s.clearButton}>
                      <Text style={s.clearText}>مسح</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            </View>

            {/* Inspected Video Preview & Quality Picker */}
            {!!inspected && (
              <View style={s.previewCard}>
                <View style={s.previewHeader}>
                  {!!inspected.thumbnail && (
                    <Image source={{ uri: inspected.thumbnail }} style={s.thumbnail} contentFit="cover" />
                  )}
                  <View style={s.previewInfo}>
                    <View style={s.previewBadges}>
                      <View style={s.miniBadge}>
                        <MaterialCommunityIcons name={getPlatformGlyph(inspected.platform) as never} size={12} color={C.greenDark} />
                        <Text style={s.miniBadgeText}>{inspected.platform}</Text>
                      </View>
                      {!!formatDuration(inspected.duration) && (
                        <View style={s.miniBadge}>
                          <Text style={s.miniBadgeText}>{formatDuration(inspected.duration)}</Text>
                        </View>
                      )}
                    </View>
                    <Text style={s.previewTitle} numberOfLines={2}>{inspected.title}</Text>
                  </View>
                </View>

                <View style={s.qualityGrid}>
                  {inspected.qualities
                    .filter((q) => {
                      if (!controlConfig.videoPolicy.enabled) return true;
                      if (q.isAudio && !controlConfig.videoPolicy.allowAudio) return false;
                      if (!q.isAudio && !controlConfig.videoPolicy.allowVideo) return false;
                      return true;
                    })
                    .map((q) => {
                      const active = selectedQuality === q.id;
                      return (
                        <Pressable
                          key={q.id}
                          disabled={busy}
                          onPress={() => setSelectedQuality(q.id)}
                          style={[s.qualityChip, active && s.qualityChipActive]}
                        >
                          {q.isAudio && (
                            <MaterialCommunityIcons
                              name="music-note"
                              size={12}
                              color={active ? C.white : C.greenDark}
                            />
                          )}
                          <Text style={[s.qualityChipText, active && s.qualityChipTextActive]}>
                            {q.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  {inspected.fastPreview && nativeAvailable && (
                    <Pressable
                      disabled={busy}
                      onPress={() => void handleDeepInspect()}
                      style={[s.qualityChip, { borderStyle: "dashed", backgroundColor: "#F2F7F4" }]}
                    >
                      <MaterialCommunityIcons name="tune-variant" size={12} color={C.greenDark} />
                      <Text style={s.qualityChipText}>جودات دقيقة</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            )}

            {/* Direct File Banner */}
            {!!directFile && (
              <View style={s.infoCard}>
                <MaterialCommunityIcons name="file-video-outline" size={18} color={C.green} />
                <Text style={s.infoTitle} numberOfLines={1}>
                  ملف مباشر ({directFile.extension.toUpperCase()}): {directFile.title}
                </Text>
              </View>
            )}

            {/* Blocked Content Card (Exact Required Card & Disabled Button — No Download / No Open Post) */}
            {blockedContent ? (
              <View style={s.blockedCard}>
                <View style={s.blockedHeader}>
                  <MaterialCommunityIcons name="shield-off-outline" size={22} color={C.danger} />
                  <Text style={s.blockedTitle}>{BLOCKED_CONTENT_CARD_TITLE}</Text>
                </View>
                <Text style={s.blockedMessage}>{INAPPROPRIATE_CONTENT_MESSAGE}</Text>
                <Pressable disabled style={s.blockedDisabledBtn}>
                  <MaterialCommunityIcons name="cancel" size={18} color="#9CA3AF" />
                  <Text style={s.blockedDisabledBtnText}>{BLOCKED_CONTENT_BUTTON_LABEL}</Text>
                </Pressable>
              </View>
            ) : policyBlockedReason ? (
              <View style={s.blockedCard}>
                <View style={s.blockedHeader}>
                  <MaterialCommunityIcons name="block-helper" size={20} color="#B45309" />
                  <Text style={[s.blockedTitle, { color: "#92400E" }]}>هذا الفيديو أو الرابط غير مسموح بتحميله</Text>
                </View>
                <Text style={[s.blockedMessage, { color: "#78350F" }]}>{policyBlockedReason}</Text>
                <Pressable disabled style={s.blockedDisabledBtn}>
                  <MaterialCommunityIcons name="cancel" size={18} color="#9CA3AF" />
                  <Text style={s.blockedDisabledBtnText}>التحميل غير مسموح حسب إعدادات الإدارة</Text>
                </Pressable>
              </View>
            ) : (
              <>
                {/* Error & Status */}
                {!!errorText && (
                  <View style={s.errorBox}>
                    <View style={s.errorRow}>
                      <MaterialCommunityIcons name="alert-circle-outline" size={18} color={C.danger} />
                      <Text style={s.errorText}>{errorText}</Text>
                    </View>
                    {Platform.OS === "android" && platformToAuthKey(inspected?.platform ?? detectedPlatform) && (
                      <Pressable
                        disabled={busy}
                        onPress={() => {
                          const p = inspected?.platform ?? detectedPlatform;
                          const authKey = platformToAuthKey(p);
                          if (authKey && p) void handleConnectPlatform(authKey, p);
                        }}
                        style={({ pressed }) => [s.errorAuthBtn, pressed && s.pressed]}
                      >
                        <MaterialCommunityIcons name="shield-key-outline" size={15} color={C.white} />
                        <Text style={s.errorAuthBtnText}>
                          منح سماح لـ {inspected?.platform ?? detectedPlatform}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                )}

                {!!statusText && (
                  <View style={s.statusBox}>
                    <View style={s.statusLine}>
                      <Text style={s.statusText}>{statusText}</Text>
                      {(busy || updatingEngine) && <ActivityIndicator size="small" color={C.green} />}
                    </View>
                    {downloading && (
                      <View style={s.progressTrack}>
                        <View style={[s.progressFill, { width: `${Math.min(100, Math.max(3, progress))}%` }]} />
                      </View>
                    )}
                  </View>
                )}

                {/* Activation Gate (shown only when admin enables it & device is not activated) */}
                {controlConfig.activationGate?.enabled && !activationState?.activated && (
                  <ActivationGateCard
                    deviceId={deviceId}
                    adminWhatsapp={controlConfig.activationGate.adminWhatsapp}
                    message={controlConfig.activationGate.message}
                    state={activationState}
                    onStateChange={(next) => {
                      setActivationState(next);
                      if (next.activated) setErrorText("");
                    }}
                    onRefreshStatus={async () => {
                      const res = await refreshActivationStatus();
                      if (res.state?.activated) setErrorText("");
                    }}
                  />
                )}

                {/* Primary CTA Button */}
                {inspected ? (
                  <Pressable
                    disabled={busy}
                    onPress={() => void startSocialDownload(inspected, selectedQuality, inspected.resolvedUrl || url.trim())}
                    style={({ pressed }) => [s.primaryButton, pressed && s.pressed, busy && s.disabled]}
                  >
                    <MaterialCommunityIcons name="download-circle-outline" size={21} color={C.white} />
                    <Text style={s.primaryButtonText}>
                      {downloading ? `جارٍ التحميل (${progress}%)…` : `تحميل (${qualityDisplayLabel(selectedQuality)})`}
                    </Text>
                  </Pressable>
                ) : directFile ? (
                  <Pressable
                    disabled={busy}
                    onPress={() => void handleDownloadDirectFile()}
                    style={({ pressed }) => [s.primaryButton, pressed && s.pressed, busy && s.disabled]}
                  >
                    <MaterialCommunityIcons name="download-circle-outline" size={21} color={C.white} />
                    <Text style={s.primaryButtonText}>
                      {downloading ? `جارٍ التنزيل (${progress}%)…` : "تنزيل الملف المباشر"}
                    </Text>
                  </Pressable>
                ) : (
                  <Pressable
                    disabled={busy}
                    onPress={() => void inspectUrl(url, false)}
                    style={({ pressed }) => [s.primaryButton, pressed && s.pressed, busy && s.disabled]}
                  >
                    <MaterialCommunityIcons name={inspecting ? "loading" : "magnify"} size={20} color={C.white} />
                    <Text style={s.primaryButtonText}>{inspecting ? "جارٍ الفحص…" : "فحص وتجهيز التحميل"}</Text>
                  </Pressable>
                )}
              </>
            )}

            {downloading && (
              <Pressable onPress={handleCancel} style={({ pressed }) => [s.cancelButton, pressed && s.pressed]}>
                <MaterialCommunityIcons name="close-circle-outline" size={18} color={C.danger} />
                <Text style={s.cancelButtonText}>إلغاء التحميل</Text>
              </Pressable>
            )}

            {!downloading && progress === 100 && (
              <Pressable onPress={() => router.push("/(tabs)/history")} style={({ pressed }) => [s.secondaryButton, pressed && s.pressed]}>
                <MaterialCommunityIcons name="play-circle-outline" size={19} color={C.greenDark} />
                <Text style={s.secondaryButtonText}>فتح السجل وتشغيل الملف</Text>
              </Pressable>
            )}

            {/* Unified Compact Panel: Preserved Settings + Platform Access + Quick Tools */}
            <View style={s.unifiedCard}>
              {/* Existing Preserved Settings */}
              <View style={s.prefRow}>
                <View style={s.prefCopy}>
                  <Text style={s.prefTitle}>حفظ الفيديو في معرض الهاتف</Text>
                </View>
                <Switch
                  value={saveToGallery}
                  onValueChange={toggleGalleryPref}
                  trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                  thumbColor={saveToGallery ? C.green : "#F4F6F5"}
                />
              </View>
              <View style={s.prefDivider} />
              <View style={s.prefRow}>
                <View style={s.prefCopy}>
                  <Text style={s.prefTitle}>تحميل تلقائي عند المشاركة</Text>
                </View>
                <Switch
                  value={autoDownloadOnShare}
                  onValueChange={toggleAutoSharePref}
                  trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                  thumbColor={autoDownloadOnShare ? C.green : "#F4F6F5"}
                />
              </View>

              {/* Platform Access & Gallery Permission (compact chips) */}
              {Platform.OS === "android" && controlConfig.showPlatformsAuth && (
                <>
                  <View style={s.prefDivider} />
                  <View style={s.authHeader}>
                    <Text style={s.authTitle}>تصاريح الحسابات والمعرض</Text>
                    <Text style={s.authHint}>للمقاطع الخاصة والمقيّدة (مطوّل للفصل)</Text>
                  </View>
                  <View style={s.authGrid}>
                    {visibleAuthPlatforms.map((item) => {
                      const connected = Boolean(connectedPlatforms[item.key]);
                      return (
                        <Pressable
                          key={item.key}
                          disabled={busy}
                          onPress={() => void handleConnectPlatform(item.key, item.label)}
                          onLongPress={() => {
                            if (connected) void handleDisconnectPlatform(item.key, item.label);
                          }}
                          style={({ pressed }) => [
                            s.authChip,
                            connected && s.authChipConnected,
                            pressed && s.pressed,
                          ]}
                        >
                          <MaterialCommunityIcons
                            name={connected ? "check-circle" : (item.icon as never)}
                            size={13}
                            color={connected ? C.white : C.greenDark}
                          />
                          <Text style={[s.authChipText, connected && s.authChipTextConnected]}>
                            {item.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                    <Pressable
                      onPress={() => void handleRequestMediaPermission()}
                      style={({ pressed }) => [
                        s.authChip,
                        mediaPermGranted === true && s.authChipConnected,
                        pressed && s.pressed,
                      ]}
                    >
                      <MaterialCommunityIcons
                        name={mediaPermGranted === true ? "folder-check" : "folder-lock-open-outline"}
                        size={13}
                        color={mediaPermGranted === true ? C.white : C.greenDark}
                      />
                      <Text style={[s.authChipText, mediaPermGranted === true && s.authChipTextConnected]}>
                        المعرض
                      </Text>
                    </Pressable>
                  </View>
                </>
              )}

              {/* Compact Utility Row */}
              {controlConfig.showUtilityRow && (
                <>
                  <View style={s.prefDivider} />
                  <View style={s.utilityRow}>
                    <Pressable disabled={busy} onPress={() => void handleImportLocal()} style={({ pressed }) => [s.utilityBtn, pressed && s.pressed]}>
                      <MaterialCommunityIcons name="file-video-outline" size={15} color={C.greenDark} />
                      <Text style={s.utilityBtnText}>استيراد فيديو</Text>
                    </Pressable>
                    {Platform.OS === "android" && (
                      <Pressable
                        disabled={busy || updatingEngine}
                        onPress={() => void handleUpdateEngine()}
                        style={({ pressed }) => [s.utilityBtn, pressed && s.pressed]}
                      >
                        <MaterialCommunityIcons name="refresh" size={15} color={C.greenDark} />
                        <Text style={s.utilityBtnText}>{updatingEngine ? "جارٍ التحديث…" : "تحديث المحرك"}</Text>
                      </Pressable>
                    )}
                  </View>
                </>
              )}
            </View>

            {/* Custom Shortcuts / Offers Managed from Admin Panel */}
            {activeCustomItems.length > 0 && (
              <View style={s.customGrid}>
                {activeCustomItems.map((item) => (
                  <Pressable
                    key={item.id}
                    onPress={() => {
                      if (item.url) void Linking.openURL(item.url).catch(() => undefined);
                    }}
                    style={({ pressed }) => [s.customCard, pressed && s.pressed]}
                  >
                    <MaterialCommunityIcons name={(item.icon || "star-outline") as never} size={17} color={C.greenDark} />
                    <View style={s.prefCopy}>
                      <Text style={s.customTitle} numberOfLines={1}>{item.title}</Text>
                      {!!item.subtitle && <Text style={s.customSub} numberOfLines={1}>{item.subtitle}</Text>}
                    </View>
                    {!!item.url && <MaterialCommunityIcons name="chevron-left" size={16} color={C.muted} />}
                  </Pressable>
                ))}
              </View>
            )}

            {/* Bottom Ad Placement (if added by admin) */}
            {controlConfig.showAdsBanner && (
              <AdBanner
                ads={controlConfig.ads}
                placement="bottom"
                onPressAd={(ad) => void trackAdClick(ad.id)}
              />
            )}
          </>
        )}

        <Text style={s.footer}>
          شارك من أي تطبيق واختر «Awwad Download»
          {engineVersion ? ` · yt-dlp ${engineVersion}` : ""} · {currentBundleLabel(Updates)}
        </Text>
      </ScrollView>
    </ScreenContainer>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 18, gap: 9 },

  topline: { minHeight: 42, flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  brandBlock: { flexDirection: "row-reverse", alignItems: "center", gap: 9, flex: 1 },
  logo: { width: 40, height: 40, borderRadius: 12, backgroundColor: C.green },
  brandName: { color: C.ink, fontSize: 16, lineHeight: 22, fontWeight: "800", textAlign: "right" },
  brandCaption: { color: C.muted, fontSize: 10, lineHeight: 14, textAlign: "right" },
  headerRight: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
  secureBadge: { flexDirection: "row-reverse", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 5, backgroundColor: "#EAF4EE", borderRadius: 16 },
  secureText: { color: C.greenDark, fontSize: 10, fontWeight: "700" },
  adminBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: C.greenDark },
  adminBtnText: { color: C.white, fontSize: 10, fontWeight: "800" },

  noticeBanner: { flexDirection: "row-reverse", alignItems: "center", gap: 7, backgroundColor: "#FEF3C7", borderColor: "#FCD34D", borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7 },
  noticeBannerText: { flex: 1, color: "#92400E", fontSize: 11, fontWeight: "700", textAlign: "right" },

  maintenanceCard: { backgroundColor: "#FFFBEB", borderColor: "#FCD34D", borderWidth: 1, borderRadius: 18, padding: 20, alignItems: "center", gap: 8, marginVertical: 12 },
  maintenanceTitle: { color: "#92400E", fontSize: 16, fontWeight: "800", textAlign: "center" },
  maintenanceText: { color: "#78350F", fontSize: 12, textAlign: "center", lineHeight: 19 },

  heroCompact: { borderRadius: 15, backgroundColor: C.deep, paddingHorizontal: 11, paddingVertical: 8, gap: 5 },
  heroTopRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  livePill: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: "#FFFFFF18", borderRadius: 16, paddingHorizontal: 7, paddingVertical: 2 },
  liveDot: { height: 4, width: 4, borderRadius: 2, backgroundColor: "#A5E6BE" },
  livePillText: { color: "#CBE8DC", fontSize: 8.5, fontWeight: "700" },
  heroTitle: { color: C.white, fontSize: 13, lineHeight: 19, fontWeight: "800", textAlign: "right" },
  platformsRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 4, marginTop: 1 },
  platformChip: { flexDirection: "row-reverse", alignItems: "center", gap: 3, backgroundColor: "#FFFFFF1A", borderRadius: 10, paddingHorizontal: 6, paddingVertical: 2 },
  platformChipText: { color: C.white, fontSize: 9, fontWeight: "700" },

  inputCard: { backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8, gap: 6 },
  inputCardError: { borderColor: "#EDB5AD" },
  textInput: { color: C.ink, minHeight: 38, paddingHorizontal: 2, fontSize: 13, writingDirection: "ltr" },
  inputBottom: { minHeight: 26, flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 6 },
  inputActions: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  pasteChip: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: "#EAF4EE", borderRadius: 12, paddingHorizontal: 9, paddingVertical: 5 },
  pasteText: { color: C.greenDark, fontSize: 11, fontWeight: "700" },
  platformPill: { flexDirection: "row-reverse", alignItems: "center", gap: 4, borderRadius: 20, backgroundColor: "#EBF6F0", paddingHorizontal: 8, paddingVertical: 4 },
  platformText: { color: C.greenDark, fontSize: 9, fontWeight: "700" },
  platformDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: "#92B4A3" },
  clearButton: { padding: 4 },
  clearText: { color: C.muted, fontSize: 11, fontWeight: "600" },

  previewCard: { backgroundColor: C.white, borderColor: "#D3E8DB", borderWidth: 1, borderRadius: 16, padding: 11, gap: 9 },
  previewHeader: { flexDirection: "row-reverse", gap: 10, alignItems: "center" },
  thumbnail: { width: 76, height: 56, borderRadius: 10, backgroundColor: "#E5EBE7" },
  previewInfo: { flex: 1, gap: 3 },
  previewBadges: { flexDirection: "row-reverse", alignItems: "center", gap: 5 },
  miniBadge: { flexDirection: "row-reverse", alignItems: "center", gap: 3, backgroundColor: "#EAF4EE", borderRadius: 10, paddingHorizontal: 6, paddingVertical: 2 },
  miniBadgeText: { color: C.greenDark, fontSize: 9, fontWeight: "700" },
  previewTitle: { color: C.ink, fontSize: 12, lineHeight: 17, fontWeight: "800", textAlign: "right" },
  qualityGrid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
  qualityChip: { flexDirection: "row-reverse", alignItems: "center", gap: 4, borderRadius: 11, borderWidth: 1, borderColor: "#CDE2D6", backgroundColor: "#F3F9F6", paddingHorizontal: 10, paddingVertical: 6 },
  qualityChipActive: { backgroundColor: C.green, borderColor: C.green },
  qualityChipText: { color: C.greenDark, fontSize: 11, fontWeight: "700" },
  qualityChipTextActive: { color: C.white },

  infoCard: { backgroundColor: "#F0F8F3", borderColor: "#D3E8DB", borderWidth: 1, borderRadius: 13, paddingHorizontal: 11, paddingVertical: 9, flexDirection: "row-reverse", alignItems: "center", gap: 7 },
  infoTitle: { flex: 1, color: C.greenDark, fontSize: 11, fontWeight: "800", textAlign: "right" },

  primaryButton: { minHeight: 46, borderRadius: 15, backgroundColor: C.green, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, shadowColor: "#176D59", shadowOpacity: 0.16, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  primaryButtonText: { color: C.white, fontSize: 14, fontWeight: "800", textAlign: "center" },
  secondaryButton: { minHeight: 40, borderRadius: 13, borderWidth: 1, borderColor: "#B9D9C7", backgroundColor: "#EDF7F0", flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 7 },
  secondaryButtonText: { color: C.greenDark, fontSize: 12, fontWeight: "800" },
  cancelButton: { minHeight: 40, borderRadius: 13, borderWidth: 1, borderColor: "#EDB5AD", backgroundColor: C.dangerBg, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 7 },
  cancelButtonText: { color: C.danger, fontSize: 13, fontWeight: "800" },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  disabled: { opacity: 0.55 },

  errorBox: { backgroundColor: C.dangerBg, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 9, gap: 7 },
  errorRow: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 7 },
  errorText: { color: C.danger, flex: 1, fontSize: 11, lineHeight: 16, textAlign: "right" },
  errorAuthBtn: { alignSelf: "flex-end", flexDirection: "row-reverse", alignItems: "center", gap: 5, backgroundColor: C.green, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  errorAuthBtnText: { color: C.white, fontSize: 11, fontWeight: "700" },
  statusBox: { gap: 5, paddingHorizontal: 2 },
  statusLine: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 8 },
  statusText: { color: C.greenDark, fontSize: 11, fontWeight: "600", textAlign: "right", flex: 1 },
  progressTrack: { height: 6, borderRadius: 8, backgroundColor: "#DDEBE3", overflow: "hidden" },
  progressFill: { height: 6, backgroundColor: C.green, borderRadius: 8, alignSelf: "flex-end" },

  unifiedCard: { backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9, gap: 8 },
  prefRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 30 },
  prefCopy: { flex: 1 },
  prefTitle: { color: C.ink, fontSize: 12, fontWeight: "700", textAlign: "right" },
  prefDivider: { height: 1, backgroundColor: C.line },

  authHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 6 },
  authTitle: { color: C.ink, fontSize: 11, fontWeight: "800", textAlign: "right" },
  authHint: { color: C.muted, fontSize: 9, textAlign: "left" },
  authGrid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
  authChip: { flexDirection: "row-reverse", alignItems: "center", gap: 4, borderRadius: 11, borderWidth: 1, borderColor: "#CDE2D6", backgroundColor: "#F3F9F6", paddingHorizontal: 9, paddingVertical: 5 },
  authChipConnected: { backgroundColor: C.green, borderColor: C.green },
  authChipText: { color: C.greenDark, fontSize: 10, fontWeight: "700" },
  authChipTextConnected: { color: C.white },

  utilityRow: { flexDirection: "row-reverse", gap: 8 },
  utilityBtn: { flex: 1, minHeight: 36, borderRadius: 11, borderWidth: 1, borderColor: "#CFE3D7", backgroundColor: "#F8FBFA", flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 8 },
  utilityBtnText: { color: C.greenDark, fontSize: 11, fontWeight: "700" },

  customGrid: { gap: 7 },
  customCard: { backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 13, paddingHorizontal: 11, paddingVertical: 9, flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  customTitle: { color: C.ink, fontSize: 12, fontWeight: "700", textAlign: "right" },
  customSub: { color: C.muted, fontSize: 10, textAlign: "right" },

  otaPill: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: "#D1FAE5", borderWidth: 1.5, borderColor: "#10B981", borderRadius: 13, paddingHorizontal: 12, paddingVertical: 10 },
  otaPillText: { flex: 1, color: "#065F46", fontSize: 11, fontWeight: "800", textAlign: "right" },
  footer: { color: "#8C9C96", fontSize: 9, textAlign: "center", marginTop: 2 },

  blockedCard: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FCA5A5",
    borderWidth: 1.5,
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  blockedHeader: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  blockedTitle: { flex: 1, color: "#991B1B", fontSize: 15, fontWeight: "900", textAlign: "right" },
  blockedMessage: { color: "#7F1D1D", fontSize: 12.5, lineHeight: 20, fontWeight: "700", textAlign: "right" },
  blockedDisabledBtn: {
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: "#E5E7EB",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 12,
  },
  blockedDisabledBtnText: { color: "#6B7280", fontSize: 13, fontWeight: "800", textAlign: "center" },
});
