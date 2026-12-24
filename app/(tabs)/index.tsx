import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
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
import { currentBundleLabel } from "@/lib/app-update";
import { ScreenContainer } from "@/components/screen-container";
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

const C = {
  ink: "#152F35",
  muted: "#6F8180",
  paper: "#F6F7F4",
  white: "#FFFFFF",
  line: "#E5EBE7",
  green: "#15866D",
  greenDark: "#0F6656",
  mint: "#DFF4EA",
  orange: "#F2A35E",
  peach: "#FFF0E2",
  danger: "#A63F37",
  dangerBg: "#FCEBE8",
  deep: "#123D3A",
};

const AUTO_GALLERY_KEY = "awadload.auto-gallery.v1";
const AUTO_SHARE_DL_KEY = "awadload.auto-share-dl.v1";

const FEATURED_PLATFORMS: { name: string; icon: string; color: string }[] = [
  { name: "YouTube", icon: "play-circle", color: "#D92D20" },
  { name: "TikTok", icon: "music-note", color: "#152F35" },
  { name: "Instagram", icon: "camera-outline", color: "#C13584" },
  { name: "Facebook", icon: "facebook", color: "#1877F2" },
  { name: "X", icon: "alpha-x-circle", color: "#152F35" },
];

const AUTH_PLATFORMS: { key: SocialAuthPlatform; label: string; icon: string }[] = [
  { key: "instagram", label: "Instagram", icon: "camera-outline" },
  { key: "youtube", label: "YouTube", icon: "play-circle" },
  { key: "tiktok", label: "TikTok", icon: "music-note" },
  { key: "facebook", label: "Facebook", icon: "facebook" },
  { key: "x", label: "X", icon: "alpha-x-circle" },
];

function PlatformPill({ platform }: { platform: VideoPlatform | null }) {
  if (!platform) return null;
  return (
    <View style={s.platformPill}>
      <MaterialCommunityIcons name={getPlatformGlyph(platform) as never} size={15} color={C.greenDark} />
      <Text style={s.platformText}>{platform}</Text>
      <View style={s.platformDot} />
      <Text style={s.platformText}>جاهز للتحميل</Text>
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

  const lastHandledExternalUrl = useRef("");
  const operationLock = useRef(false);
  const activeProcessId = useRef<string | null>(null);
  const directDownloadHandle = useRef<DirectDownloadHandle | null>(null);

  const detectedPlatform = useMemo(() => classifyVideoUrl(url.trim()), [url]);
  const nativeAvailable = isOnDeviceDownloaderAvailable();

  useEffect(() => {
    void loadDownloadHistory();
    void getDownloaderEngineVersion().then((v) => { if (v) setEngineVersion(v); });
    void getConnectedSocialPlatforms().then((map) => setConnectedPlatforms(map));
    void MediaLibrary.getPermissionsAsync().then((res) => setMediaPermGranted(res.granted)).catch(() => undefined);
    void AsyncStorage.multiGet([AUTO_GALLERY_KEY, AUTO_SHARE_DL_KEY]).then((entries) => {
      const map = Object.fromEntries(entries);
      if (map[AUTO_GALLERY_KEY] === "no") setSaveToGallery(false);
      if (map[AUTO_SHARE_DL_KEY] === "yes") setAutoDownloadOnShare(true);
    }).catch(() => undefined);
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
    setStatusText("يجري تحميل الفيديو على جهازك…");

    const recordId = processId;
    const isAudio = isAudioQuality(quality);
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
        onProgress: (pct, eta) => {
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
  }, [nativeAvailable, saveToGallery]);

  const inspectUrl = useCallback(async (rawInput: string, autoStartIfEnabled = false) => {
    const extracted = extractUrlFromText(rawInput) || rawInput.trim();
    if (!extracted) {
      setErrorText("الصق رابط الفيديو أو شاركه من تطبيق السوشيال ميديا أولًا.");
      return;
    }

    const platform = classifyVideoUrl(extracted);
    if (!platform) {
      setErrorText("أدخل رابط HTTPS صالحًا من YouTube أو TikTok أو Instagram أو Facebook أو X أو أي منصة فيديو.");
      setStatusText("");
      return;
    }

    setUrl(extracted);
    setErrorText("");
    setInspected(null);
    setDirectFile(null);

    const direct = classifyDirectFileUrl(extracted);
    if (direct.ok) {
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
    setStatusText(`يجري فحص رابط ${platform} وجلب الجودات المتاحة…`);

    try {
      const video = await inspectSocialVideo(extracted);
      setInspected(video);
      setSelectedQuality("best");
      setStatusText("تم تجهيز الفيديو! اختر الجودة ثم اضغط «تحميل الفيديو الآن».");
      operationLock.current = false;
      setBusy(false);
      setInspecting(false);

      if (autoStartIfEnabled && autoDownloadOnShare) {
        void startSocialDownload(video, "best", extracted);
      }
    } catch (error) {
      operationLock.current = false;
      setBusy(false);
      setInspecting(false);
      setErrorText(error instanceof Error ? error.message : "تعذّر فحص الرابط. تأكد أن الفيديو عام ثم حاول مجددًا.");
      setStatusText("");
    }
  }, [autoDownloadOnShare, nativeAvailable, startSocialDownload]);

  // Handle incoming Share Sheet links (ACTION_SEND from YouTube, TikTok, FB, IG, X, etc.)
  useEffect(() => {
    if (!hasShareIntent) return;
    const sharedUrl = shareIntent.webUrl || extractUrlFromText(shareIntent.text);
    resetShareIntent();
    if (!sharedUrl) {
      void Promise.resolve().then(() => {
        setErrorText("لم نعثر على رابط فيديو في المحتوى الذي تمت مشاركته.");
      });
      return;
    }
    if (sharedUrl === lastHandledExternalUrl.current) return;
    lastHandledExternalUrl.current = sharedUrl;
    void inspectUrl(sharedUrl, true);
  }, [hasShareIntent, shareIntent.webUrl, shareIntent.text, resetShareIntent, inspectUrl]);

  // Handle incoming "Open with" / ACTION_VIEW links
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
  }, [directFile, saveToGallery]);

  const handleCancel = useCallback(() => {
    setStatusText("يجري إلغاء التحميل…");
    if (activeProcessId.current) {
      void cancelSocialDownload(activeProcessId.current);
    }
    void directDownloadHandle.current?.cancel();
  }, []);

  const handleImportLocal = useCallback(async () => {
    if (operationLock.current) return;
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
      const imported = await copyVideoIntoApp({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType, size: asset.size }, FileSystem);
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
      setErrorText(error instanceof Error ? error.message : "تعذّر استيراد الفيديو.");
      setStatusText("");
    } finally {
      operationLock.current = false;
      setBusy(false);
    }
  }, [saveToGallery]);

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
    setErrorText("");
    setStatusText("");
    setProgress(0);
  };

  return (
    <ScreenContainer edges={["top", "left", "right"]} style={{ backgroundColor: C.paper }}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {/* Top brand bar */}
        <View style={s.topline}>
          <View style={s.brandBlock}>
            <View style={s.logo}>
              <MaterialCommunityIcons name="arrow-down-bold" size={23} color={C.white} />
            </View>
            <View>
              <Text style={s.brandName}>عواد تحميل</Text>
              <Text style={s.brandCaption}>تحميل مباشر من جميع المنصات</Text>
            </View>
          </View>
          <View style={s.secureBadge}>
            <MaterialCommunityIcons name="cellphone-arrow-down" size={15} color={C.green} />
            <Text style={s.secureText}>على الهاتف</Text>
          </View>
        </View>

        {/* Hero banner */}
        <View style={s.hero}>
          <View style={s.heroDecoOne} />
          <View style={s.heroDecoTwo} />
          <View style={s.heroTag}>
            <View style={s.liveDot} />
            <Text style={s.heroTagText}>يظهر في قائمة «مشاركة» لأي منصة</Text>
          </View>
          <Text style={s.heroTitle}>حمّل فيديوهاتك{"\n"}من كل المنصات.</Text>
          <Text style={s.heroSubtitle}>
            شارك الفيديو من أي تطبيق إلى «عواد تحميل» أو الصق الرابط هنا لتحميله فورًا بالجودة التي تناسبك أو كصوت MP3.
          </Text>
          <View style={s.platformsRow}>
            {FEATURED_PLATFORMS.map((p) => (
              <View key={p.name} style={s.platformChip}>
                <MaterialCommunityIcons name={p.icon as never} size={13} color={C.white} />
                <Text style={s.platformChipText}>{p.name}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* URL input card */}
        <View style={s.sectionHeading}>
          <Text style={s.sectionTitle}>رابط الفيديو</Text>
          <Text style={s.sectionHint}>الصق الرابط أو شاركه مباشرة</Text>
        </View>

        <View style={[s.inputCard, !!errorText && s.inputCardError]}>
          <View style={s.inputLabelRow}>
            <MaterialCommunityIcons name="link-variant" size={17} color={C.green} />
            <Text style={s.inputLabel}>رابط منشور YouTube أو TikTok أو Instagram أو Facebook أو X</Text>
          </View>
          <TextInput
            value={url}
            onChangeText={(value) => {
              setUrl(value);
              setErrorText("");
              setInspected(null);
              setDirectFile(null);
              setStatusText("");
            }}
            placeholder="https://..."
            placeholderTextColor="#91A09D"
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

        {/* Inspected video card with thumbnail & quality picker */}
        {!!inspected && (
          <View style={s.previewCard}>
            <View style={s.previewHeader}>
              {!!inspected.thumbnail && (
                <Image source={{ uri: inspected.thumbnail }} style={s.thumbnail} contentFit="cover" />
              )}
              <View style={s.previewInfo}>
                <View style={s.previewBadges}>
                  <View style={s.miniBadge}>
                    <MaterialCommunityIcons name={getPlatformGlyph(inspected.platform) as never} size={13} color={C.greenDark} />
                    <Text style={s.miniBadgeText}>{inspected.platform}</Text>
                  </View>
                  {!!formatDuration(inspected.duration) && (
                    <View style={s.miniBadge}>
                      <Text style={s.miniBadgeText}>{formatDuration(inspected.duration)}</Text>
                    </View>
                  )}
                </View>
                <Text style={s.previewTitle} numberOfLines={2}>{inspected.title}</Text>
                {!!inspected.uploader && (
                  <Text style={s.previewUploader} numberOfLines={1}>{inspected.uploader}</Text>
                )}
              </View>
            </View>

            <Text style={s.qualityHeading}>اختر الجودة أو الصيغة:</Text>
            <View style={s.qualityGrid}>
              {inspected.qualities.map((q) => {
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
                        size={13}
                        color={active ? C.white : C.greenDark}
                      />
                    )}
                    <Text style={[s.qualityChipText, active && s.qualityChipTextActive]}>
                      {q.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {/* Direct file card */}
        {!!directFile && (
          <View style={s.infoCard}>
            <View style={s.infoHeading}>
              <MaterialCommunityIcons name="file-video-outline" size={20} color={C.green} />
              <Text style={s.infoTitle}>ملف فيديو مباشر ({directFile.extension.toUpperCase()})</Text>
            </View>
            <Text style={s.videoTitle}>{directFile.title} — {directFile.host}</Text>
          </View>
        )}

        {/* Errors & Status */}
        {!!errorText && (
          <View style={s.errorBox}>
            <View style={s.errorRow}>
              <MaterialCommunityIcons name="alert-circle-outline" size={20} color={C.danger} />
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
                <MaterialCommunityIcons name="shield-key-outline" size={16} color={C.white} />
                <Text style={s.errorAuthBtnText}>
                  منح سماح لـ {inspected?.platform ?? detectedPlatform} (تسجيل الدخول)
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

        {/* Primary CTA */}
        {inspected ? (
          <Pressable
            disabled={busy}
            onPress={() => void startSocialDownload(inspected, selectedQuality, url.trim())}
            style={({ pressed }) => [s.primaryButton, pressed && s.pressed, busy && s.disabled]}
          >
            <MaterialCommunityIcons name="download-circle-outline" size={22} color={C.white} />
            <Text style={s.primaryButtonText}>
              {downloading ? `جارٍ التحميل (${progress}%)…` : `تحميل (${qualityDisplayLabel(selectedQuality)})`}
            </Text>
            {!busy && <MaterialCommunityIcons name="arrow-left" size={19} color={C.white} />}
          </Pressable>
        ) : directFile ? (
          <Pressable
            disabled={busy}
            onPress={() => void handleDownloadDirectFile()}
            style={({ pressed }) => [s.primaryButton, pressed && s.pressed, busy && s.disabled]}
          >
            <MaterialCommunityIcons name="download-circle-outline" size={22} color={C.white} />
            <Text style={s.primaryButtonText}>
              {downloading ? `جارٍ التنزيل (${progress}%)…` : "تنزيل الملف المباشر"}
            </Text>
            {!busy && <MaterialCommunityIcons name="arrow-left" size={19} color={C.white} />}
          </Pressable>
        ) : (
          <Pressable
            disabled={busy}
            onPress={() => void inspectUrl(url, false)}
            style={({ pressed }) => [s.primaryButton, pressed && s.pressed, busy && s.disabled]}
          >
            <MaterialCommunityIcons name={inspecting ? "loading" : "magnify"} size={22} color={C.white} />
            <Text style={s.primaryButtonText}>{inspecting ? "جارٍ فحص الفيديو…" : "فحص وتجهيز التحميل"}</Text>
            {!busy && <MaterialCommunityIcons name="arrow-left" size={19} color={C.white} />}
          </Pressable>
        )}

        {downloading && (
          <Pressable onPress={handleCancel} style={({ pressed }) => [s.cancelButton, pressed && s.pressed]}>
            <MaterialCommunityIcons name="close-circle-outline" size={20} color={C.danger} />
            <Text style={s.cancelButtonText}>إلغاء التحميل</Text>
          </Pressable>
        )}

        {!downloading && progress === 100 && (
          <Pressable onPress={() => router.push("/(tabs)/history")} style={({ pressed }) => [s.secondaryButton, pressed && s.pressed]}>
            <MaterialCommunityIcons name="play-circle-outline" size={21} color={C.greenDark} />
            <Text style={s.secondaryButtonText}>فتح السجل وتشغيل الملف المحمّل</Text>
          </Pressable>
        )}

        {/* Preferences card */}
        <View style={s.prefsCard}>
          <View style={s.prefRow}>
            <View style={s.prefCopy}>
              <Text style={s.prefTitle}>حفظ الفيديو في معرض الهاتف</Text>
              <Text style={s.prefDesc}>يظهر في المعرض بجانب حفظه داخل السجل</Text>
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
              <Text style={s.prefDesc}>يبدأ التحميل بأفضل جودة فور مشاركة الرابط للتطبيق</Text>
            </View>
            <Switch
              value={autoDownloadOnShare}
              onValueChange={toggleAutoSharePref}
              trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
              thumbColor={autoDownloadOnShare ? C.green : "#F4F6F5"}
            />
          </View>
        </View>

        {/* Platform Access & Permissions Card */}
        {Platform.OS === "android" && (
          <View style={s.authCard}>
            <View style={s.authHeader}>
              <MaterialCommunityIcons name="shield-check-outline" size={18} color={C.greenDark} />
              <View style={s.prefCopy}>
                <Text style={s.prefTitle}>تصاريح السوشيال ميديا والهاتف</Text>
                <Text style={s.prefDesc}>
                  اربط حساباتك لمنح التطبيق الصلاحية الكاملة لتحميل الفيديوهات الخاصة والمقيّدة من كل المنصات (اضغط مطولًا لفصل الجلسة).
                </Text>
              </View>
            </View>
            <View style={s.authGrid}>
              {AUTH_PLATFORMS.map((item) => {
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
                      size={15}
                      color={connected ? C.white : C.greenDark}
                    />
                    <Text style={[s.authChipText, connected && s.authChipTextConnected]}>
                      {item.label} {connected ? "· متصل" : ""}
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
                  size={15}
                  color={mediaPermGranted === true ? C.white : C.greenDark}
                />
                <Text style={[s.authChipText, mediaPermGranted === true && s.authChipTextConnected]}>
                  إذن المعرض {mediaPermGranted === true ? "· ممنوح" : ""}
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Share hint */}
        <View style={s.shareHint}>
          <View style={s.shareIcon}>
            <MaterialCommunityIcons name="share-variant" size={18} color={C.greenDark} />
          </View>
          <View style={s.shareCopy}>
            <Text style={s.shareTitle}>التحميل أثناء المشاهدة في أي تطبيق</Text>
            <Text style={s.shareDescription}>
              اضغط «مشاركة» داخل YouTube أو TikTok أو Instagram أو Facebook أو X واختر «Awwad Download»، أو افتح أي رابط بالتطبيق مباشرة.
            </Text>
          </View>
        </View>

        {/* Secondary actions: Local import & Engine update */}
        <View style={s.utilityRow}>
          <Pressable disabled={busy} onPress={() => void handleImportLocal()} style={({ pressed }) => [s.utilityBtn, pressed && s.pressed]}>
            <MaterialCommunityIcons name="file-video-outline" size={17} color={C.greenDark} />
            <Text style={s.utilityBtnText}>استيراد من الهاتف</Text>
          </Pressable>
          {Platform.OS === "android" && (
            <Pressable
              disabled={busy || updatingEngine}
              onPress={() => void handleUpdateEngine()}
              style={({ pressed }) => [s.utilityBtn, pressed && s.pressed]}
            >
              <MaterialCommunityIcons name="refresh" size={17} color={C.greenDark} />
              <Text style={s.utilityBtnText}>{updatingEngine ? "جارٍ التحديث…" : "تحديث محرك التحميل"}</Text>
            </Pressable>
          )}
        </View>

        <Text style={s.footer}>
          {engineVersion ? `محرك yt-dlp: ${engineVersion} · ` : ""}
          {currentBundleLabel(Updates)}
        </Text>
      </ScrollView>
    </ScreenContainer>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 30, gap: 15 },
  topline: { minHeight: 52, flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  brandBlock: { flexDirection: "row-reverse", alignItems: "center", gap: 11 },
  logo: { width: 42, height: 42, borderRadius: 15, backgroundColor: C.green, alignItems: "center", justifyContent: "center" },
  brandName: { color: C.ink, fontSize: 18, lineHeight: 28, fontWeight: "800", textAlign: "right" },
  brandCaption: { color: C.muted, fontSize: 10, lineHeight: 16, textAlign: "right" },
  secureBadge: { flexDirection: "row-reverse", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: "#EAF4EE", borderRadius: 20 },
  secureText: { color: C.greenDark, fontSize: 10, fontWeight: "700" },

  hero: { borderRadius: 26, backgroundColor: C.deep, paddingHorizontal: 20, paddingVertical: 22, overflow: "hidden", gap: 10 },
  heroDecoOne: { position: "absolute", width: 180, height: 180, borderRadius: 100, backgroundColor: "#1A5A4F", top: -105, left: -38 },
  heroDecoTwo: { position: "absolute", width: 130, height: 130, borderRadius: 100, borderColor: "#B4DFCB22", borderWidth: 1, bottom: -70, right: -18 },
  heroTag: { alignSelf: "flex-end", flexDirection: "row-reverse", alignItems: "center", gap: 7, backgroundColor: "#FFFFFF14", borderRadius: 30, paddingHorizontal: 10, paddingVertical: 5 },
  liveDot: { height: 6, width: 6, borderRadius: 4, backgroundColor: "#A5E6BE" },
  heroTagText: { color: "#C6E5D8", fontSize: 10, fontWeight: "600" },
  heroTitle: { color: C.white, fontSize: 25, lineHeight: 38, fontWeight: "800", textAlign: "right", marginTop: 2 },
  heroSubtitle: { color: "#D2E5DF", fontSize: 12, lineHeight: 21, textAlign: "right" },
  platformsRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6, marginTop: 4 },
  platformChip: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: "#FFFFFF18", borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5 },
  platformChipText: { color: C.white, fontSize: 10, fontWeight: "700" },

  sectionHeading: { flexDirection: "row-reverse", alignItems: "baseline", justifyContent: "space-between", marginTop: 2 },
  sectionTitle: { color: C.ink, fontSize: 16, fontWeight: "800", textAlign: "right" },
  sectionHint: { color: C.muted, fontSize: 10, textAlign: "left" },

  inputCard: { backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 20, paddingHorizontal: 15, paddingTop: 13, paddingBottom: 11, gap: 8 },
  inputCardError: { borderColor: "#EDB5AD" },
  inputLabelRow: { flexDirection: "row-reverse", alignItems: "center", gap: 7 },
  inputLabel: { flex: 1, color: C.ink, fontSize: 11, lineHeight: 20, fontWeight: "700", textAlign: "right" },
  textInput: { color: C.ink, minHeight: 42, paddingHorizontal: 2, fontSize: 13, writingDirection: "ltr" },
  inputBottom: { minHeight: 28, flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 8 },
  inputActions: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  pasteChip: { flexDirection: "row-reverse", alignItems: "center", gap: 5, backgroundColor: "#EAF4EE", borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 },
  pasteText: { color: C.greenDark, fontSize: 11, fontWeight: "700" },
  platformPill: { flexDirection: "row-reverse", alignItems: "center", gap: 5, borderRadius: 30, backgroundColor: "#EBF6F0", paddingHorizontal: 9, paddingVertical: 5 },
  platformText: { color: C.greenDark, fontSize: 9, fontWeight: "700" },
  platformDot: { width: 3, height: 3, borderRadius: 3, backgroundColor: "#92B4A3" },
  clearButton: { padding: 4 },
  clearText: { color: C.muted, fontSize: 11, fontWeight: "600" },

  previewCard: { backgroundColor: C.white, borderColor: "#D3E8DB", borderWidth: 1, borderRadius: 20, padding: 14, gap: 12 },
  previewHeader: { flexDirection: "row-reverse", gap: 12, alignItems: "center" },
  thumbnail: { width: 92, height: 68, borderRadius: 12, backgroundColor: "#E5EBE7" },
  previewInfo: { flex: 1, gap: 4 },
  previewBadges: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
  miniBadge: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: "#EAF4EE", borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3 },
  miniBadgeText: { color: C.greenDark, fontSize: 10, fontWeight: "700" },
  previewTitle: { color: C.ink, fontSize: 13, lineHeight: 20, fontWeight: "800", textAlign: "right" },
  previewUploader: { color: C.muted, fontSize: 10, textAlign: "right" },
  qualityHeading: { color: C.ink, fontSize: 12, fontWeight: "700", textAlign: "right" },
  qualityGrid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
  qualityChip: { flexDirection: "row-reverse", alignItems: "center", gap: 4, borderRadius: 14, borderWidth: 1, borderColor: "#CDE2D6", backgroundColor: "#F3F9F6", paddingHorizontal: 12, paddingVertical: 8 },
  qualityChipActive: { backgroundColor: C.green, borderColor: C.green },
  qualityChipText: { color: C.greenDark, fontSize: 12, fontWeight: "700" },
  qualityChipTextActive: { color: C.white },

  infoCard: { backgroundColor: "#F0F8F3", borderColor: "#D3E8DB", borderWidth: 1, borderRadius: 18, padding: 14, gap: 8 },
  infoHeading: { flexDirection: "row-reverse", alignItems: "center", gap: 7 },
  infoTitle: { flex: 1, color: C.greenDark, fontSize: 12, fontWeight: "800", textAlign: "right" },
  videoTitle: { color: C.ink, fontSize: 12, fontWeight: "600", textAlign: "right" },

  primaryButton: { minHeight: 54, borderRadius: 18, backgroundColor: C.green, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 10, shadowColor: "#176D59", shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  primaryButtonText: { color: C.white, fontSize: 15, fontWeight: "800", textAlign: "center" },
  secondaryButton: { minHeight: 48, borderRadius: 16, borderWidth: 1, borderColor: "#B9D9C7", backgroundColor: "#EDF7F0", flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8 },
  secondaryButtonText: { color: C.greenDark, fontSize: 13, fontWeight: "800" },
  cancelButton: { minHeight: 46, borderRadius: 16, borderWidth: 1, borderColor: "#EDB5AD", backgroundColor: C.dangerBg, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8 },
  cancelButtonText: { color: C.danger, fontSize: 14, fontWeight: "800" },
  pressed: { opacity: 0.83, transform: [{ scale: 0.99 }] },
  disabled: { opacity: 0.55 },

  errorBox: { backgroundColor: C.dangerBg, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 11, gap: 9 },
  errorRow: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 9 },
  errorText: { color: C.danger, flex: 1, fontSize: 11, lineHeight: 18, textAlign: "right" },
  errorAuthBtn: { alignSelf: "flex-end", flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: C.green, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  errorAuthBtnText: { color: C.white, fontSize: 11, fontWeight: "700" },
  statusBox: { gap: 8, paddingHorizontal: 3 },
  statusLine: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 8 },
  statusText: { color: C.greenDark, fontSize: 11, fontWeight: "600", textAlign: "right", flex: 1 },
  progressTrack: { height: 7, borderRadius: 10, backgroundColor: "#DDEBE3", overflow: "hidden" },
  progressFill: { height: 7, backgroundColor: C.green, borderRadius: 10, alignSelf: "flex-end" },

  prefsCard: { backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, gap: 10 },
  prefRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 10 },
  prefCopy: { flex: 1, gap: 2 },
  prefTitle: { color: C.ink, fontSize: 12, fontWeight: "700", textAlign: "right" },
  prefDesc: { color: C.muted, fontSize: 10, textAlign: "right", lineHeight: 15 },
  prefDivider: { height: 1, backgroundColor: C.line },

  authCard: { backgroundColor: C.white, borderColor: "#D3E8DB", borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, gap: 10 },
  authHeader: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 9 },
  authGrid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
  authChip: { flexDirection: "row-reverse", alignItems: "center", gap: 5, borderRadius: 14, borderWidth: 1, borderColor: "#CDE2D6", backgroundColor: "#F3F9F6", paddingHorizontal: 11, paddingVertical: 7 },
  authChipConnected: { backgroundColor: C.green, borderColor: C.green },
  authChipText: { color: C.greenDark, fontSize: 11, fontWeight: "700" },
  authChipTextConnected: { color: C.white },

  shareHint: { backgroundColor: "#EEF3EF", borderRadius: 17, paddingHorizontal: 12, paddingVertical: 11, flexDirection: "row-reverse", alignItems: "center", gap: 11 },
  shareIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: "#DCEDE4", alignItems: "center", justifyContent: "center" },
  shareCopy: { flex: 1, gap: 3 },
  shareTitle: { color: C.ink, fontSize: 11, fontWeight: "800", textAlign: "right" },
  shareDescription: { color: C.muted, fontSize: 10, lineHeight: 17, textAlign: "right" },

  utilityRow: { flexDirection: "row-reverse", gap: 10 },
  utilityBtn: { flex: 1, minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: "#CFE3D7", backgroundColor: C.white, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 10 },
  utilityBtnText: { color: C.greenDark, fontSize: 11, fontWeight: "700" },

  footer: { color: "#92A19B", fontSize: 9, textAlign: "center", marginTop: -2 },
});
