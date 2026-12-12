import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { File, FileMode, Paths } from "expo-file-system";
import { fetch as expoFetch } from "expo/fetch";
import * as MediaLibrary from "expo-media-library/legacy";
import { useShareIntentContext } from "expo-share-intent";
import { ScreenContainer } from "@/components/screen-container";
import { addDownload, loadDownloadHistory, type DownloadRecord } from "@/lib/download-history";
import { readSharedVideoLink } from "@/lib/shared-video-link";
import { reviewVideoUrl, type LinkReview } from "@/lib/local-link-review";
import { saveDirectMp4 } from "@/lib/direct-mp4";
import { copyVideoIntoApp } from "@/lib/local-import";
import { saveVideoToGalleryIfRequested } from "@/lib/local-gallery";
import { classifyVideoUrl, extractUrlFromText, getPlatformGlyph, type VideoPlatform } from "@/lib/share-url";

const C = { ink: "#152F35", muted: "#6F8180", paper: "#F6F7F4", white: "#FFFFFF", line: "#E5EBE7", green: "#15866D", greenDark: "#0F6656", mint: "#DFF4EA", orange: "#F2A35E", peach: "#FFF0E2", danger: "#A63F37", dangerBg: "#FCEBE8", deep: "#123D3A" };

function PlatformPill({ platform }: { platform: VideoPlatform | null }) {
  if (!platform) return null;
  return <View style={s.platformPill}><MaterialCommunityIcons name={getPlatformGlyph(platform) as never} size={16} color={C.greenDark} /><Text style={s.platformText}>{platform}</Text><View style={s.platformDot} /><Text style={s.platformText}>فحص محلي</Text></View>;
}

function askToSaveInGallery(): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: boolean) => { if (settled) return; settled = true; resolve(value); };
    Alert.alert(
      "حفظ نسخة في المعرض؟",
      "سيبقى الفيديو داخل التطبيق على أي حال. لن نطلب إذن المعرض إلا إذا اخترت حفظ نسخة فيه.",
      [
        { text: "داخل التطبيق فقط", style: "cancel", onPress: () => finish(false) },
        { text: "نعم، احفظ في المعرض", onPress: () => finish(true) },
      ],
      { cancelable: true, onDismiss: () => finish(false) },
    );
  });
}

export default function HomeScreen() {
  const [url, setUrl] = useState("");
  const [linkReview, setLinkReview] = useState<LinkReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [errorText, setErrorText] = useState("");
  const handledShare = useRef<unknown>(null);
  const operationLock = useRef(false);
  const { hasShareIntent, shareIntent, resetShareIntent, error: shareError } = useShareIntentContext();
  const detectedPlatform = useMemo(() => classifyVideoUrl(url.trim()), [url]);

  useEffect(() => { void loadDownloadHistory().catch(() => {}); }, []);

  const inspectLocally = useCallback((candidate: string) => {
    const review = reviewVideoUrl(candidate);
    if (!review) {
      setLinkReview(null);
      setErrorText("أدخل رابط HTTPS صالحًا من منصة معروفة. لا تُرسل بيانات دخول أو روابط موقعة.");
      setStatusText("");
      return;
    }
    setLinkReview(review);
    setErrorText("");
    setStatusText("تم تحديد نوع الرابط على الجهاز دون الاتصال بالمنصة أو إرسال الرابط إلى خادم.");
  }, []);

  useEffect(() => {
    const noLink = "لم نعثر على رابط فيديو صالح في المشاركة. انسخ رابط المنشور والصقه هنا.";
    if (!hasShareIntent) {
      handledShare.current = null;
      if (shareError) setErrorText(noLink);
      return;
    }
    if (handledShare.current === shareIntent) return;
    handledShare.current = shareIntent;
    const sharedUrl = readSharedVideoLink(shareIntent);
    try { resetShareIntent(false); }
    catch { /* A native reset failure must not close the screen. */ }
    if (!sharedUrl) {
      setLinkReview(null); setStatusText(""); setErrorText(noLink);
      return;
    }
    setUrl(sharedUrl);
    inspectLocally(sharedUrl);
  }, [hasShareIntent, shareIntent, shareError, resetShareIntent, inspectLocally]);

  const manualInspect = () => {
    const extracted = extractUrlFromText(url) || url.trim();
    if (!extracted) { setErrorText("الصق رابط منشور أو ملف MP4 أولًا."); return; }
    setUrl(extracted);
    inspectLocally(extracted);
  };

  const openPost = async () => {
    if (!linkReview) return;
    try { await Linking.openURL(linkReview.url); }
    catch { setErrorText("تعذر فتح الرابط. تحقق من صحته وحاول مرة أخرى."); }
  };

  const downloadMp4 = async () => {
    if (!linkReview?.canDownloadMp4 || Platform.OS !== "android" || operationLock.current) return;
    operationLock.current = true;
    setBusy(true); setErrorText(""); setStatusText("يجري تنزيل ملف MP4 من المصدر على جهازك…");
    const id = `mp4-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
    let targetUri: string | undefined;
    let mediaAssetId: string | undefined;
    try {
      targetUri = await saveDirectMp4(linkReview.url, expoFetch, () => {
        const partial = new File(Paths.cache, `${id}.partial`);
        const final = new File(Paths.document, `${id}.mp4`);
        partial.create();
        let handle: ReturnType<File["open"]> | undefined;
        const close = () => { const fileHandle = handle; handle = undefined; fileHandle?.close(); };
        try { handle = partial.open(FileMode.WriteOnly); }
        catch (error) { if (partial.exists) partial.delete(); throw error; }
        const writer = handle;
        return {
          write: (bytes) => writer.writeBytes(bytes),
          finish: async () => { close(); await partial.move(final); return final.uri; },
          discard: () => { try { close(); } finally { if (partial.exists) partial.delete(); } },
        };
      });
      const gallery = await saveVideoToGalleryIfRequested(targetUri, await askToSaveInGallery(), MediaLibrary);
      mediaAssetId = gallery.mediaAssetId;
      await loadDownloadHistory();
      await addDownload({
        id, title: "فيديو MP4 من رابط مباشر", sourceUrl: "local-import", platform: "الجهاز",
        quality: "الملف الأصلي", createdAt: new Date().toISOString(), state: "completed",
        progress: 100, localUri: targetUri, mediaAssetId,
      });
      setStatusText(`تم تنزيل الفيديو وإضافته للسجل.${gallery.note}`);
    } catch (error) {
      if (mediaAssetId) await MediaLibrary.deleteAssetsAsync([mediaAssetId]).catch(() => undefined);
      if (targetUri) await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => undefined);
      setErrorText(error instanceof Error && /[\u0600-\u06ff]/.test(error.message)
        ? error.message : "تعذّر حفظ ملف MP4 على الجهاز.");
      setStatusText("");
    } finally {
      operationLock.current = false;
      setBusy(false);
    }
  };

  const importVideo = useCallback(async () => {
    if (operationLock.current) return;
    operationLock.current = true;
    setBusy(true); setErrorText(""); setStatusText("افتح منتقي ملفات الجهاز واختر فيديو محفوظًا لديك…");
    let targetUri: string | null = null;
    let createdMediaAssetId: string | undefined;
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: "video/*", multiple: false, copyToCacheDirectory: true });
      if (result.canceled) { setStatusText("تم إلغاء اختيار الملف؛ لم يُستورد شيء."); return; }
      const asset = result.assets[0];
      if (!asset) throw new Error("لم يُرجع منتقي الملفات ملفًا صالحًا.");
      setStatusText("يجري نسخ الفيديو إلى مساحة التطبيق الخاصة…");
      const imported = await copyVideoIntoApp({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType, size: asset.size }, FileSystem);
      const { id } = imported;
      targetUri = imported.uri;

      let mediaAssetId: string | undefined;
      const galleryResult = await saveVideoToGalleryIfRequested(targetUri, await askToSaveInGallery(), MediaLibrary);
      mediaAssetId = galleryResult.mediaAssetId;
      createdMediaAssetId = mediaAssetId;
      const galleryNote = galleryResult.note;

      const title = asset.name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").trim().slice(0, 120) || "فيديو مستورد";
      const record: DownloadRecord = {
        id,
        title,
        sourceUrl: "local-import",
        platform: "الجهاز",
        quality: "الملف الأصلي",
        createdAt: new Date().toISOString(),
        state: "completed",
        progress: 100,
        localUri: targetUri,
        mediaAssetId,
      };
      await addDownload(record);
      setStatusText(`تم استيراد الفيديو إلى سجل التطبيق.${galleryNote}`);
    } catch (error) {
      if (createdMediaAssetId) await MediaLibrary.deleteAssetsAsync([createdMediaAssetId]).catch(() => undefined);
      if (targetUri) await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => undefined);
      setErrorText(error instanceof Error ? error.message : "تعذر استيراد الفيديو إلى هذا الجهاز.");
      setStatusText("");
    } finally {
      operationLock.current = false;
      setBusy(false);
    }
  }, []);

  return (
    <ScreenContainer edges={["top", "left", "right"]} style={{ backgroundColor: C.paper }}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={s.topline}><View style={s.brandBlock}><View style={s.logo}><MaterialCommunityIcons name="arrow-down-bold" size={23} color={C.white} /></View><View><Text style={s.brandName}>عواد تحميل</Text><Text style={s.brandCaption}>استيراد محلي يحترم خصوصيتك</Text></View></View><View style={s.secureBadge}><MaterialCommunityIcons name="shield-check-outline" size={15} color={C.green} /><Text style={s.secureText}>على جهازك</Text></View></View>
        <View style={s.hero}><View style={s.heroDecoOne} /><View style={s.heroDecoTwo} /><View style={s.heroTag}><View style={s.liveDot} /><Text style={s.heroTagText}>لا نرسل روابط المنشورات للخادم</Text></View><Text style={s.heroTitle}>فيديوهاتك،{"\n"}بخصوصية أوضح.</Text><Text style={s.heroSubtitle}>افتح منشورًا، نزّل ملف MP4 من مصدر مدعوم، أو استورد فيديو محفوظًا لديك.</Text><View style={s.heroFooter}><View style={s.heroLine} /><Text style={s.heroFooterText}>YouTube · Instagram · Facebook · X</Text></View><MaterialCommunityIcons name="play-box-multiple-outline" size={90} color="#FFFFFF20" style={s.heroIcon} /></View>
        <View style={s.sectionHeading}><Text style={s.sectionTitle}>افتح رابط فيديو</Text><Text style={s.sectionHint}>الفحص محلي على جهازك</Text></View>
        <View style={[s.inputCard, !!errorText && s.inputCardError]}><View style={s.inputLabelRow}><MaterialCommunityIcons name="link-variant" size={17} color={C.green} /><Text style={s.inputLabel}>رابط منشور أو ملف MP4 مباشر</Text><Text style={s.optional}>يدوي</Text></View><TextInput value={url} onChangeText={(value) => { setUrl(value); setErrorText(""); setLinkReview(null); setStatusText(""); }} placeholder="الصق رابط HTTPS…" placeholderTextColor="#91A09D" style={s.textInput} autoCapitalize="none" autoCorrect={false} keyboardType="url" textAlign="right" returnKeyType="go" onSubmitEditing={manualInspect} /><View style={s.inputBottom}><PlatformPill platform={detectedPlatform} /><Pressable onPress={() => { setUrl(""); setLinkReview(null); setStatusText(""); setErrorText(""); }} hitSlop={10} style={s.clearButton}><Text style={s.clearText}>مسح</Text></Pressable></View></View>
        {!!linkReview && <View style={s.infoCard}><View style={s.infoHeading}><MaterialCommunityIcons name="information-outline" size={20} color={C.green} /><Text style={s.infoTitle}>رابط {linkReview.platform}</Text></View><Text style={s.videoTitle}>{linkReview.guidance}</Text></View>}
        {!!errorText && <View style={s.errorBox}><MaterialCommunityIcons name="alert-circle-outline" size={20} color={C.danger} /><Text style={s.errorText}>{errorText}</Text></View>}
        {!!statusText && <View style={s.statusBox}><View style={s.statusLine}><Text style={s.statusText}>{statusText}</Text>{busy && <ActivityIndicator size="small" color={C.green} />}</View></View>}
        {linkReview?.canDownloadMp4 && Platform.OS === "android" ? <Pressable disabled={busy} onPress={() => void downloadMp4()} style={({ pressed }) => [s.primaryButton, pressed && s.pressed, busy && s.disabled]}><MaterialCommunityIcons name="download" size={21} color={C.white} /><Text style={s.primaryButtonText}>تنزيل ملف MP4 على الجهاز</Text></Pressable> : linkReview ? <Pressable disabled={busy} onPress={() => void openPost()} style={({ pressed }) => [s.primaryButton, pressed && s.pressed, busy && s.disabled]}><MaterialCommunityIcons name="open-in-new" size={21} color={C.white} /><Text style={s.primaryButtonText}>{linkReview.canDownloadMp4 ? "فتح ملف MP4 في المتصفح" : "فتح المنشور في المنصة"}</Text><MaterialCommunityIcons name="arrow-left" size={19} color={C.white} /></Pressable> : <Pressable disabled={busy} onPress={manualInspect} style={({ pressed }) => [s.primaryButton, pressed && s.pressed, busy && s.disabled]}><MaterialCommunityIcons name="magnify" size={22} color={C.white} /><Text style={s.primaryButtonText}>فحص الرابط محليًا</Text><MaterialCommunityIcons name="arrow-left" size={19} color={C.white} /></Pressable>}
        <Pressable disabled={busy} onPress={() => void importVideo()} style={({ pressed }) => [s.secondaryButton, pressed && s.pressed, busy && s.disabled]}><MaterialCommunityIcons name="file-video-outline" size={22} color={C.greenDark} /><Text style={s.secondaryButtonText}>استيراد فيديو من الهاتف</Text></Pressable>
        <View style={s.shareHint}><View style={s.shareIcon}><MaterialCommunityIcons name="share-variant" size={18} color={C.greenDark} /></View><View style={s.shareCopy}><Text style={s.shareTitle}>تشارك من تطبيق آخر؟</Text><Text style={s.shareDescription}>اختر «مشاركة» ثم عواد تحميل. يُفحص الرابط محليًا دون إرساله للخادم.</Text></View><MaterialCommunityIcons name="chevron-left" size={20} color="#91A09D" /></View>
        <View style={s.rightsCard}><View style={s.rightsIcon}><MaterialCommunityIcons name="copyright" size={16} color="#A96C28" /></View><Text style={s.rightsText}>استورد أو احفظ فقط المحتوى الذي تملكه أو لديك إذن صريح به. لا يتجاوز التطبيق تسجيل الدخول أو DRM أو قيود المنصات. {"\n"}YouTube: استخدم YouTube Studio أو Google Takeout لفيديوهاتك، ثم استورد الملف.</Text></View><Text style={s.footer}>ملفاتك المستوردة تبقى على هذا الجهاز حتى تحذفها من السجل.</Text>
      </ScrollView>
    </ScreenContainer>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 30, gap: 17 },
  topline: { minHeight: 53, flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  brandBlock: { flexDirection: "row-reverse", alignItems: "center", gap: 11 }, logo: { width: 42, height: 42, borderRadius: 15, backgroundColor: C.green, alignItems: "center", justifyContent: "center" },
  brandName: { color: C.ink, fontSize: 18, fontWeight: "800", textAlign: "right" }, brandCaption: { color: C.muted, fontSize: 10, marginTop: 2, textAlign: "right" },
  secureBadge: { flexDirection: "row-reverse", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: "#EAF4EE", borderRadius: 20 }, secureText: { color: C.greenDark, fontSize: 10, fontWeight: "700" },
  hero: { minHeight: 205, borderRadius: 28, backgroundColor: C.deep, padding: 22, overflow: "hidden", justifyContent: "center", gap: 8 }, heroDecoOne: { position: "absolute", width: 180, height: 180, borderRadius: 100, backgroundColor: "#1A5A4F", top: -105, left: -38 }, heroDecoTwo: { position: "absolute", width: 130, height: 130, borderRadius: 100, borderColor: "#B4DFCB22", borderWidth: 1, bottom: -70, right: -18 },
  heroTag: { alignSelf: "flex-end", flexDirection: "row-reverse", alignItems: "center", gap: 7, backgroundColor: "#FFFFFF14", borderRadius: 30, paddingHorizontal: 10, paddingVertical: 6 }, liveDot: { height: 6, width: 6, borderRadius: 4, backgroundColor: "#A5E6BE" }, heroTagText: { color: "#C6E5D8", fontSize: 10, fontWeight: "600" }, heroTitle: { color: C.white, fontSize: 28, lineHeight: 35, fontWeight: "800", textAlign: "right", marginTop: 2 }, heroSubtitle: { maxWidth: "80%", color: "#D2E5DF", fontSize: 12, lineHeight: 19, textAlign: "right" }, heroFooter: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginTop: 5 }, heroLine: { width: 22, height: 2, backgroundColor: C.orange, borderRadius: 4 }, heroFooterText: { color: "#B8D2CA", fontSize: 9 }, heroIcon: { position: "absolute", left: 9, top: 66 },
  sectionHeading: { flexDirection: "row-reverse", alignItems: "baseline", justifyContent: "space-between", marginTop: 2 }, sectionTitle: { color: C.ink, fontSize: 17, fontWeight: "800", textAlign: "right" }, sectionHint: { color: C.muted, fontSize: 10, textAlign: "left" },
  inputCard: { backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 21, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, gap: 8 }, inputCardError: { borderColor: "#EDB5AD" }, inputLabelRow: { flexDirection: "row-reverse", alignItems: "center", gap: 7 }, inputLabel: { color: C.ink, fontSize: 12, fontWeight: "700" }, optional: { marginRight: "auto", color: "#9BA7A4", fontSize: 10 }, textInput: { color: C.ink, minHeight: 40, paddingHorizontal: 2, fontSize: 13, writingDirection: "rtl" }, inputBottom: { minHeight: 24, flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }, platformPill: { flexDirection: "row-reverse", alignItems: "center", gap: 6, borderRadius: 30, backgroundColor: "#EBF6F0", paddingHorizontal: 9, paddingVertical: 5 }, platformText: { color: C.greenDark, fontSize: 9, fontWeight: "700" }, platformDot: { width: 3, height: 3, borderRadius: 3, backgroundColor: "#92B4A3" }, clearButton: { padding: 3 }, clearText: { color: C.muted, fontSize: 10 },
  infoCard: { backgroundColor: "#F0F8F3", borderColor: "#D3E8DB", borderWidth: 1, borderRadius: 18, padding: 14, gap: 9 }, infoHeading: { flexDirection: "row-reverse", alignItems: "center", gap: 7 }, infoTitle: { color: C.greenDark, fontSize: 12, fontWeight: "800" }, videoTitle: { color: C.ink, fontSize: 12, lineHeight: 19, fontWeight: "600", textAlign: "right" },
  primaryButton: { minHeight: 56, borderRadius: 19, backgroundColor: C.green, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 10, shadowColor: "#176D59", shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 }, primaryButtonText: { color: C.white, fontSize: 15, fontWeight: "800" }, secondaryButton: { minHeight: 53, borderRadius: 18, borderWidth: 1, borderColor: "#B9D9C7", backgroundColor: "#EDF7F0", flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 9 }, secondaryButtonText: { color: C.greenDark, fontSize: 14, fontWeight: "800" }, pressed: { opacity: 0.83, transform: [{ scale: 0.99 }] }, disabled: { opacity: 0.55 },
  errorBox: { backgroundColor: C.dangerBg, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 11, flexDirection: "row-reverse", alignItems: "flex-start", gap: 9 }, errorText: { color: C.danger, flex: 1, fontSize: 11, lineHeight: 17, textAlign: "right" }, statusBox: { gap: 8, paddingHorizontal: 3 }, statusLine: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 8 }, statusText: { color: C.greenDark, fontSize: 11, fontWeight: "600", textAlign: "right", flex: 1 },
  shareHint: { minHeight: 66, backgroundColor: "#EEF3EF", borderRadius: 17, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row-reverse", alignItems: "center", gap: 11 }, shareIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: "#DCEDE4", alignItems: "center", justifyContent: "center" }, shareCopy: { flex: 1, gap: 3 }, shareTitle: { color: C.ink, fontSize: 11, fontWeight: "800", textAlign: "right" }, shareDescription: { color: C.muted, fontSize: 10, lineHeight: 15, textAlign: "right" },
  rightsCard: { flexDirection: "row-reverse", gap: 9, alignItems: "flex-start", backgroundColor: C.peach, borderColor: "#F5DEC7", borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 11 }, rightsIcon: { width: 24, height: 24, borderRadius: 8, backgroundColor: "#FCE3C8", alignItems: "center", justifyContent: "center" }, rightsText: { flex: 1, color: "#805C37", fontSize: 10, lineHeight: 16, textAlign: "right", fontWeight: "600" }, footer: { color: "#92A19B", fontSize: 9, textAlign: "center", marginTop: -4 },
});
