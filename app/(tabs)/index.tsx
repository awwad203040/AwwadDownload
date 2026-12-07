import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import * as MediaLibrary from "expo-media-library/legacy";
import { useShareIntentContext } from "expo-share-intent";
import { ScreenContainer } from "@/components/screen-container";
import { addDownload, loadDownloadHistory, updateDownload, type DownloadRecord } from "@/lib/download-history";
import { getRemoteFileUrl, getRemoteDownload, inspectVideo, startRemoteDownload, type VideoInfo } from "@/lib/download-client";
import { classifyVideoUrl, extractUrlFromText, getPlatformGlyph, type VideoPlatform } from "@/lib/share-url";

const C = { ink: "#152F35", muted: "#6F8180", paper: "#F6F7F4", white: "#FFFFFF", line: "#E5EBE7", green: "#15866D", greenDark: "#0F6656", mint: "#DFF4EA", orange: "#F2A35E", peach: "#FFF0E2", danger: "#A63F37", dangerBg: "#FCEBE8", deep: "#123D3A" };
const RIGHTS_KEY = "awadload.rights-accepted.v1";
const RIGHTS_NOTICE = "للاستخدام الشخصي أو للمحتوى الذي أملكه أو أملك إذنًا صريحًا بتنزيله فقط. احترم حقوق النشر وشروط المنصات.";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function ProgressBar({ progress }: { progress: number }) {
  return <View style={s.progressTrack}><View style={[s.progressFill, { width: `${Math.min(100, Math.max(2, progress))}%` }]} /></View>;
}
function PlatformPill({ platform }: { platform: VideoPlatform | null }) {
  if (!platform) return null;
  return <View style={s.platformPill}><MaterialCommunityIcons name={getPlatformGlyph(platform) as never} size={16} color={C.greenDark} /><Text style={s.platformText}>{platform}</Text><View style={s.platformDot} /><Text style={s.platformText}>رابط مدعوم</Text></View>;
}

export default function HomeScreen() {
  const [url, setUrl] = useState("");
  const [videoInfo, setVideoInfo] = useState<VideoInfo | null>(null);
  const [quality, setQuality] = useState("best");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState("");
  const [errorText, setErrorText] = useState("");
  const [consentOpen, setConsentOpen] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [pendingConsent, setPendingConsent] = useState<{ url: string; info: VideoInfo; quality?: string } | null>(null);
  const lastSharedUrl = useRef("");
  const downloadLock = useRef(false);
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const detectedPlatform = useMemo(() => classifyVideoUrl(url.trim()), [url]);
  useEffect(() => { void loadDownloadHistory(); }, []);

  const beginDownload = useCallback(async (sourceUrl: string, info: VideoInfo, selectedQuality: string) => {
    if (downloadLock.current) return;
    downloadLock.current = true;
    setBusy(true); setErrorText(""); setStatusText("يجري تجهيز رابط التنزيل…"); setProgress(1);
    let recordId: string | null = null;
    try {
      const started = await startRemoteDownload(sourceUrl, selectedQuality, info.title);
      const record: DownloadRecord = { id: started.id, title: info.title, sourceUrl, platform: info.platform, quality: selectedQuality === "best" ? "أفضل جودة" : `${selectedQuality}p`, createdAt: new Date().toISOString(), state: "downloading", progress: 0 };
      recordId = started.id;
      await addDownload(record);
      let remote = await getRemoteDownload(started.id);
      const timeoutAt = Date.now() + 15 * 60_000;
      while (remote.state === "queued" || remote.state === "downloading") {
        const percent = Math.min(68, Math.round(remote.progress * 0.68));
        setProgress(percent); setStatusText(remote.state === "queued" ? "في قائمة التنزيل…" : "يجري جلب الفيديو من المصدر…");
        await updateDownload(started.id, { progress: percent });
        if (Date.now() > timeoutAt) throw new Error("تجاوز التنزيل الوقت المحدد. تحقق من الاتصال ثم حاول مجددًا.");
        await wait(1100); remote = await getRemoteDownload(started.id);
      }
      if (remote.state !== "completed") throw new Error(remote.error || "تعذّر تنزيل الفيديو.");
      setStatusText("يُحفظ الفيديو على جهازك…");
      const filename = remote.filename || `video-${started.id}.mp4`;
      const ext = filename.includes(".") ? filename.split(".").pop()!.replace(/[^a-zA-Z0-9]/g, "") : "mp4";
      const directory = FileSystem.documentDirectory || FileSystem.cacheDirectory;
      if (!directory) throw new Error("لا تتوفر مساحة ملفات مؤقتة على الجهاز.");
      const target = `${directory}${started.id}.${ext || "mp4"}`;
      const task = FileSystem.createDownloadResumable(getRemoteFileUrl(started.id), target, {}, (event) => {
        const ratio = event.totalBytesExpectedToWrite > 0 ? event.totalBytesWritten / event.totalBytesExpectedToWrite : 0;
        const next = Math.min(97, 68 + Math.round(ratio * 29));
        setProgress(next); if (recordId) void updateDownload(recordId, { progress: next });
      });
      const saved = await task.downloadAsync();
      if (!saved?.uri) throw new Error("لم يتم حفظ الملف على الجهاز.");
      let mediaAssetId: string | undefined;
      let galleryNote = "";
      try {
        let permission = await MediaLibrary.getPermissionsAsync(false, ["video"]);
        if (!permission.granted) permission = await MediaLibrary.requestPermissionsAsync(false, ["video"]);
        if (!permission.granted) throw new Error("لم يُمنح إذن إضافة الفيديو إلى المعرض.");
        mediaAssetId = (await MediaLibrary.createAssetAsync(saved.uri)).id;
      } catch (galleryError) {
        const reason = galleryError instanceof Error ? galleryError.message : "تعذر نسخ الملف";
        galleryNote = ` — تعذر حفظه في المعرض (${reason}). ستجده داخل التطبيق ويمكنك إعادة المحاولة من السجل.`;
      }
      await updateDownload(started.id, { state: "completed", progress: 100, localUri: saved.uri, mediaAssetId });
      setProgress(100); setStatusText(`اكتمل التنزيل${galleryNote}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "تعذّر إكمال التنزيل.";
      setErrorText(message); setStatusText(""); if (recordId) await updateDownload(recordId, { state: "failed", error: message });
    } finally { downloadLock.current = false; setBusy(false); }
  }, []);

  const requestRights = useCallback(async (sourceUrl: string, info: VideoInfo, autoStart: boolean) => {
    if (await AsyncStorage.getItem(RIGHTS_KEY) === "yes") {
      if (autoStart) void beginDownload(sourceUrl, info, "best");
      return;
    }
    setConsentChecked(false); setPendingConsent({ url: sourceUrl, info, quality: "best" }); setConsentOpen(true);
  }, [beginDownload]);

  const inspect = useCallback(async (sourceUrl: string, autoStart: boolean) => {
    const platform = classifyVideoUrl(sourceUrl);
    if (!platform) { setErrorText("أدخل رابط HTTPS عامًا من منصة فيديو مدعومة."); return; }
    setBusy(true); setErrorText(""); setVideoInfo(null); setStatusText("يجري التعرّف على الفيديو والجودة المتاحة…");
    try {
      const result = await inspectVideo(sourceUrl);
      const info = { ...result, platform: result.platform || platform };
      setVideoInfo(info); setQuality("best");
      setStatusText(autoStart ? "تم العثور على الفيديو؛ سيبدأ التنزيل تلقائيًا بعد تنبيه الحقوق." : "أُعد الرابط. اختر الجودة ثم اضغط تحميل الفيديو.");
      setBusy(false);
      if (autoStart) await requestRights(sourceUrl, info, true);
    } catch (error) { setErrorText(error instanceof Error ? error.message : "لم نتمكن من الوصول إلى الفيديو."); setStatusText(""); setBusy(false); }
  }, [requestRights]);

  useEffect(() => {
    if (!hasShareIntent) return;
    const sharedUrl = shareIntent.webUrl || extractUrlFromText(shareIntent.text);
    resetShareIntent();
    if (!sharedUrl || sharedUrl === lastSharedUrl.current) {
      if (!sharedUrl) setErrorText("لم نعثر على رابط فيديو في المحتوى الذي تمت مشاركته.");
      return;
    }
    lastSharedUrl.current = sharedUrl; setUrl(sharedUrl); setVideoInfo(null); setErrorText("");
    void inspect(sharedUrl, true);
  }, [hasShareIntent, shareIntent.webUrl, shareIntent.text, resetShareIntent, inspect]);

  const manualInspect = () => {
    const extracted = extractUrlFromText(url) || url.trim();
    if (!extracted) { setErrorText("الصق رابط الفيديو أولًا."); return; }
    setUrl(extracted); void inspect(extracted, false);
  };
  const confirmRights = async () => {
    if (!consentChecked || !pendingConsent) return;
    await AsyncStorage.setItem(RIGHTS_KEY, "yes");
    const pending = pendingConsent; setConsentOpen(false); setPendingConsent(null);
    void beginDownload(pending.url, pending.info, pending.quality || "best");
  };
  const manualDownload = async () => {
    if (!videoInfo) return;
    if (await AsyncStorage.getItem(RIGHTS_KEY) !== "yes") {
      setPendingConsent({ url: url.trim(), info: videoInfo, quality }); setConsentChecked(false); setConsentOpen(true); return;
    }
    void beginDownload(url.trim(), videoInfo, quality);
  };

  return (
    <ScreenContainer edges={["top", "left", "right"]} style={{ backgroundColor: C.paper }}>
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={s.topline}><View style={s.brandBlock}><View style={s.logo}><MaterialCommunityIcons name="arrow-down-bold" size={23} color={C.white} /></View><View><Text style={s.brandName}>عواد تحميل</Text><Text style={s.brandCaption}>احفظ الفيديو المصرّح به بسهولة</Text></View></View><View style={s.secureBadge}><MaterialCommunityIcons name="shield-check-outline" size={15} color={C.green} /><Text style={s.secureText}>آمن وواضح</Text></View></View>
        <View style={s.hero}><View style={s.heroDecoOne} /><View style={s.heroDecoTwo} /><View style={s.heroTag}><View style={s.liveDot} /><Text style={s.heroTagText}>رابطك، بدون تعقيد</Text></View><Text style={s.heroTitle}>الفيديو معك،{"\n"}بخطوة واحدة.</Text><Text style={s.heroSubtitle}>شارك رابطًا إلى عواد تحميل، وسيبدأ التعرّف والتنزيل مباشرة.</Text><View style={s.heroFooter}><View style={s.heroLine} /><Text style={s.heroFooterText}>TikTok · YouTube · ومنصات فيديو أخرى مدعومة</Text></View><MaterialCommunityIcons name="play-box-multiple-outline" size={90} color="#FFFFFF20" style={s.heroIcon} /></View>
        <View style={s.sectionHeading}><Text style={s.sectionTitle}>أضف رابط الفيديو</Text><Text style={s.sectionHint}>أو شاركه من التطبيق مباشرة</Text></View>
        <View style={[s.inputCard, !!errorText && s.inputCardError]}><View style={s.inputLabelRow}><MaterialCommunityIcons name="link-variant" size={17} color={C.green} /><Text style={s.inputLabel}>رابط الفيديو</Text><Text style={s.optional}>يدوي</Text></View><TextInput value={url} onChangeText={(value) => { setUrl(value); setErrorText(""); setVideoInfo(null); }} placeholder="الصق رابط فيديو HTTPS عامًا…" placeholderTextColor="#91A09D" style={s.textInput} autoCapitalize="none" autoCorrect={false} keyboardType="url" textAlign="right" returnKeyType="go" onSubmitEditing={manualInspect} /><View style={s.inputBottom}><PlatformPill platform={detectedPlatform} /><Pressable onPress={() => setUrl("")} hitSlop={10} style={s.clearButton}><Text style={s.clearText}>مسح</Text></Pressable></View></View>
        {!!videoInfo && !busy && <View style={s.infoCard}><View style={s.infoHeading}><MaterialCommunityIcons name="check-circle" size={20} color={C.green} /><Text style={s.infoTitle}>عُثر على الفيديو</Text></View><Text numberOfLines={2} style={s.videoTitle}>{videoInfo.title}</Text><Text style={s.qualityLabel}>الجودة المتاحة</Text><View style={s.qualityRow}>{videoInfo.qualities.map((option) => <Pressable key={option.id} onPress={() => setQuality(option.id)} style={[s.qualityChip, quality === option.id && s.qualityChipActive]}><Text style={[s.qualityChipText, quality === option.id && s.qualityChipTextActive]}>{option.label}</Text></Pressable>)}</View></View>}
        {!!errorText && <View style={s.errorBox}><MaterialCommunityIcons name="alert-circle-outline" size={20} color={C.danger} /><Text style={s.errorText}>{errorText}</Text></View>}
        {!!statusText && <View style={s.statusBox}><View style={s.statusLine}><Text style={s.statusText}>{statusText}</Text>{busy && <ActivityIndicator size="small" color={C.green} />}</View>{busy && progress > 0 && <ProgressBar progress={progress} />}</View>}
        {videoInfo ? <Pressable disabled={busy} onPress={manualDownload} style={({ pressed }) => [s.primaryButton, (pressed || busy) && s.pressed, busy && s.disabled]}>{busy ? <ActivityIndicator color={C.white} /> : <MaterialCommunityIcons name="download-circle-outline" size={22} color={C.white} />}<Text style={s.primaryButtonText}>{busy ? "جارٍ التحميل…" : "تحميل الفيديو"}</Text>{!busy && <MaterialCommunityIcons name="arrow-left" size={19} color={C.white} />}</Pressable> : <Pressable disabled={busy} onPress={manualInspect} style={({ pressed }) => [s.primaryButton, (pressed || busy) && s.pressed, busy && s.disabled]}>{busy ? <ActivityIndicator color={C.white} /> : <MaterialCommunityIcons name="magnify" size={22} color={C.white} />}<Text style={s.primaryButtonText}>{busy ? "يجري فحص الرابط…" : "فحص الرابط"}</Text>{!busy && <MaterialCommunityIcons name="arrow-left" size={19} color={C.white} />}</Pressable>}
        <View style={s.shareHint}><View style={s.shareIcon}><MaterialCommunityIcons name="share-variant" size={18} color={C.greenDark} /></View><View style={s.shareCopy}><Text style={s.shareTitle}>تشارك من تطبيق آخر؟</Text><Text style={s.shareDescription}>اضغط «مشاركة» ثم اختر عواد تحميل — لا حاجة للصق الرابط.</Text></View><MaterialCommunityIcons name="chevron-left" size={20} color="#91A09D" /></View>
        <View style={s.rightsCard}><View style={s.rightsIcon}><MaterialCommunityIcons name="copyright" size={16} color="#A96C28" /></View><Text style={s.rightsText}>{RIGHTS_NOTICE}</Text></View><Text style={s.footer}>عواد تحميل يحترم خصوصيتك وحقوق صانعي المحتوى.</Text>
      </ScrollView>
      <Modal visible={consentOpen} transparent animationType="fade" onRequestClose={() => setConsentOpen(false)}><View style={s.modalShade}><View style={s.modalCard}><View style={s.modalSymbol}><MaterialCommunityIcons name="scale-balance" size={28} color={C.greenDark} /></View><Text style={s.modalTitle}>قبل أن نبدأ</Text><Text style={s.modalDescription}>{RIGHTS_NOTICE}{"\n\n"}عواد تحميل لا يسجّل الدخول إلى حسابات المنصات ولا يصل إلى الفيديوهات الخاصة.</Text><Pressable onPress={() => setConsentChecked((checked) => !checked)} style={s.checkRow}><View style={[s.checkbox, consentChecked && s.checkboxOn]}>{consentChecked && <MaterialCommunityIcons name="check" size={16} color={C.white} />}</View><Text style={s.checkLabel}>أؤكد أن لدي الحق في تنزيل هذا المحتوى.</Text></Pressable><Pressable disabled={!consentChecked} onPress={confirmRights} style={[s.modalConfirm, !consentChecked && s.disabled]}><Text style={s.modalConfirmText}>موافق، ابدأ التنزيل</Text><MaterialCommunityIcons name="arrow-left" size={19} color={C.white} /></Pressable><Pressable onPress={() => { setConsentOpen(false); setPendingConsent(null); setStatusText("تم الإلغاء؛ لم يبدأ التنزيل."); }} style={s.cancelButton}><Text style={s.cancelText}>إلغاء</Text></Pressable></View></View></Modal>
    </ScreenContainer>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 30, gap: 17 }, topline: { minHeight: 53, flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }, brandBlock: { flexDirection: "row-reverse", alignItems: "center", gap: 11 }, logo: { width: 42, height: 42, borderRadius: 15, backgroundColor: C.green, alignItems: "center", justifyContent: "center", transform: [{ rotate: "-5deg" }] }, brandName: { color: C.ink, fontSize: 18, fontWeight: "800", textAlign: "right" }, brandCaption: { color: C.muted, fontSize: 10, marginTop: 2, textAlign: "right" }, secureBadge: { flexDirection: "row-reverse", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: "#EAF4EE", borderRadius: 20 }, secureText: { color: C.greenDark, fontSize: 10, fontWeight: "700" },
  hero: { minHeight: 205, borderRadius: 28, backgroundColor: C.deep, padding: 22, overflow: "hidden", justifyContent: "center", gap: 8 }, heroDecoOne: { position: "absolute", width: 180, height: 180, borderRadius: 100, backgroundColor: "#1A5A4F", top: -105, left: -38 }, heroDecoTwo: { position: "absolute", width: 130, height: 130, borderRadius: 100, borderColor: "#B4DFCB22", borderWidth: 1, bottom: -70, right: -18 }, heroTag: { alignSelf: "flex-end", flexDirection: "row-reverse", alignItems: "center", gap: 7, backgroundColor: "#FFFFFF14", borderRadius: 30, paddingHorizontal: 10, paddingVertical: 6 }, liveDot: { height: 6, width: 6, borderRadius: 4, backgroundColor: "#A5E6BE" }, heroTagText: { color: "#C6E5D8", fontSize: 10, fontWeight: "600" }, heroTitle: { color: C.white, fontSize: 28, lineHeight: 35, fontWeight: "800", textAlign: "right", marginTop: 2 }, heroSubtitle: { maxWidth: "78%", color: "#D2E5DF", fontSize: 12, lineHeight: 19, textAlign: "right" }, heroFooter: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginTop: 5 }, heroLine: { width: 22, height: 2, backgroundColor: C.orange, borderRadius: 4 }, heroFooterText: { color: "#B8D2CA", fontSize: 9, letterSpacing: 0.2 }, heroIcon: { position: "absolute", left: 9, top: 66 },
  sectionHeading: { flexDirection: "row-reverse", alignItems: "baseline", justifyContent: "space-between", marginTop: 2 }, sectionTitle: { color: C.ink, fontSize: 17, fontWeight: "800", textAlign: "right" }, sectionHint: { color: C.muted, fontSize: 10, textAlign: "left" }, inputCard: { backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 21, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, gap: 8 }, inputCardError: { borderColor: "#EDB5AD" }, inputLabelRow: { flexDirection: "row-reverse", alignItems: "center", gap: 7 }, inputLabel: { color: C.ink, fontSize: 12, fontWeight: "700" }, optional: { marginRight: "auto", color: "#9BA7A4", fontSize: 10 }, textInput: { color: C.ink, minHeight: 40, paddingHorizontal: 2, fontSize: 13, writingDirection: "rtl" }, inputBottom: { minHeight: 24, flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" }, platformPill: { flexDirection: "row-reverse", alignItems: "center", gap: 6, borderRadius: 30, backgroundColor: "#EBF6F0", paddingHorizontal: 9, paddingVertical: 5 }, platformText: { color: C.greenDark, fontSize: 9, fontWeight: "700" }, platformDot: { width: 3, height: 3, borderRadius: 3, backgroundColor: "#92B4A3" }, clearButton: { padding: 3 }, clearText: { color: C.muted, fontSize: 10 },
  infoCard: { backgroundColor: "#F0F8F3", borderColor: "#D3E8DB", borderWidth: 1, borderRadius: 18, padding: 14, gap: 9 }, infoHeading: { flexDirection: "row-reverse", alignItems: "center", gap: 7 }, infoTitle: { color: C.greenDark, fontSize: 12, fontWeight: "800" }, videoTitle: { color: C.ink, fontSize: 12, lineHeight: 18, fontWeight: "600", textAlign: "right" }, qualityLabel: { color: C.muted, fontSize: 10, textAlign: "right", marginTop: 2 }, qualityRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 7 }, qualityChip: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: C.white, borderWidth: 1, borderColor: "#DCE7E0" }, qualityChipActive: { backgroundColor: C.deep, borderColor: C.deep }, qualityChipText: { color: C.ink, fontSize: 10, fontWeight: "700" }, qualityChipTextActive: { color: C.white },
  primaryButton: { minHeight: 56, borderRadius: 19, backgroundColor: C.green, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 10, shadowColor: "#176D59", shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 }, primaryButtonText: { color: C.white, fontSize: 15, fontWeight: "800" }, pressed: { opacity: 0.83, transform: [{ scale: 0.99 }] }, disabled: { opacity: 0.55 }, errorBox: { backgroundColor: C.dangerBg, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 11, flexDirection: "row-reverse", alignItems: "flex-start", gap: 9 }, errorText: { color: C.danger, flex: 1, fontSize: 11, lineHeight: 17, textAlign: "right" }, statusBox: { gap: 8, paddingHorizontal: 3 }, statusLine: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 8 }, statusText: { color: C.greenDark, fontSize: 11, fontWeight: "600", textAlign: "right", flex: 1 }, progressTrack: { height: 6, borderRadius: 10, backgroundColor: "#DDEBE3", overflow: "hidden" }, progressFill: { height: 6, backgroundColor: C.green, borderRadius: 10, alignSelf: "flex-end" },
  shareHint: { minHeight: 66, backgroundColor: "#EEF3EF", borderRadius: 17, paddingHorizontal: 12, paddingVertical: 10, flexDirection: "row-reverse", alignItems: "center", gap: 11 }, shareIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: "#DCEDE4", alignItems: "center", justifyContent: "center" }, shareCopy: { flex: 1, gap: 3 }, shareTitle: { color: C.ink, fontSize: 11, fontWeight: "800", textAlign: "right" }, shareDescription: { color: C.muted, fontSize: 10, lineHeight: 15, textAlign: "right" }, rightsCard: { flexDirection: "row-reverse", gap: 9, alignItems: "flex-start", backgroundColor: C.peach, borderColor: "#F5DEC7", borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 11 }, rightsIcon: { width: 24, height: 24, borderRadius: 8, backgroundColor: "#FCE3C8", alignItems: "center", justifyContent: "center" }, rightsText: { flex: 1, color: "#805C37", fontSize: 10, lineHeight: 16, textAlign: "right", fontWeight: "600" }, footer: { color: "#92A19B", fontSize: 9, textAlign: "center", marginTop: -4 },
  modalShade: { flex: 1, backgroundColor: "#0A211F9C", justifyContent: "center", padding: 23 }, modalCard: { backgroundColor: C.white, borderRadius: 26, padding: 23, gap: 13, alignItems: "stretch" }, modalSymbol: { width: 52, height: 52, borderRadius: 18, backgroundColor: C.mint, alignItems: "center", justifyContent: "center", alignSelf: "center" }, modalTitle: { color: C.ink, fontSize: 20, fontWeight: "800", textAlign: "center" }, modalDescription: { color: C.muted, fontSize: 12, lineHeight: 20, textAlign: "right" }, checkRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingVertical: 4 }, checkbox: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: "#AABBB2", alignItems: "center", justifyContent: "center" }, checkboxOn: { backgroundColor: C.green, borderColor: C.green }, checkLabel: { color: C.ink, fontSize: 11, fontWeight: "700", flex: 1, textAlign: "right" }, modalConfirm: { minHeight: 50, borderRadius: 15, backgroundColor: C.green, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8 }, modalConfirmText: { color: C.white, fontSize: 13, fontWeight: "800" }, cancelButton: { alignSelf: "center", paddingVertical: 7, paddingHorizontal: 18 }, cancelText: { color: C.muted, fontSize: 12, fontWeight: "700" },
});
