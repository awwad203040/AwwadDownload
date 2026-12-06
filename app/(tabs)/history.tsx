import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as MediaLibrary from "expo-media-library/legacy";
import * as Sharing from "expo-sharing";
import { VideoView, useVideoPlayer } from "expo-video";
import { ScreenContainer } from "@/components/screen-container";
import { loadDownloadHistory, removeDownload, updateDownload, useDownloadHistory, type DownloadRecord } from "@/lib/download-history";
import { getPlatformGlyph } from "@/lib/share-url";

const C = { ink: "#152F35", muted: "#70817F", paper: "#F6F7F4", white: "#FFFFFF", line: "#E5EBE7", green: "#15866D", dark: "#123D3A", pale: "#EAF4EE", red: "#A63F37" };

function VideoPlayer({ uri, onClose }: { uri: string; onClose: () => void }) {
  const player = useVideoPlayer(uri, (instance) => instance.play());
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={s.playerScreen}>
        <Pressable onPress={onClose} style={s.closePlayer}><MaterialCommunityIcons name="close" size={25} color={C.white} /></Pressable>
        <VideoView player={player} style={s.video} nativeControls contentFit="contain" />
      </View>
    </Modal>
  );
}

function DownloadRow({ record, onPlay, onDelete, onSaveToGallery }: { record: DownloadRecord; onPlay: () => void; onDelete: () => void; onSaveToGallery: () => void }) {
  const date = new Date(record.createdAt).toLocaleDateString("ar", { day: "numeric", month: "short" });
  const share = async () => {
    if (!record.localUri) return;
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(record.localUri, { mimeType: "video/mp4", dialogTitle: "مشاركة الفيديو" });
    else await Share.share({ url: record.localUri, message: record.title });
  };
  return (
    <View style={s.item}>
      <View style={[s.itemIcon, record.state === "completed" ? s.itemReady : s.itemPending]}>
        <MaterialCommunityIcons name={getPlatformGlyph(record.platform) as never} size={22} color={record.state === "completed" ? C.green : "#B37B43"} />
      </View>
      <View style={s.itemMain}>
        <Text style={s.itemTitle} numberOfLines={2}>{record.title}</Text>
        <View style={s.itemMeta}><Text style={s.metaText}>{record.platform}</Text><View style={s.metaDot} /><Text style={s.metaText}>{date}</Text><View style={s.metaDot} /><Text style={s.metaText}>{record.quality}</Text></View>
        {record.state === "downloading" && <View style={s.itemState}><View style={s.tinyTrack}><View style={[s.tinyFill, { width: `${Math.max(record.progress, 4)}%` }]} /></View><Text style={s.stateText}>قيد التنزيل · {record.progress}%</Text></View>}
        {record.state === "failed" && <Text style={s.failedText} numberOfLines={2}>{record.error || "تعذر التنزيل"}</Text>}
        {record.state === "completed" && <Text style={s.doneText}>{record.mediaAssetId ? "محفوظ في المعرض" : "محفوظ داخل التطبيق"}</Text>}
      </View>
      <View style={s.actions}>
        {record.state === "completed" && record.localUri && <Pressable onPress={onPlay} hitSlop={7} style={s.actionButton}><MaterialCommunityIcons name="play" size={18} color={C.green} /></Pressable>}
        {record.state === "completed" && record.localUri && <Pressable onPress={() => void share()} hitSlop={7} style={s.actionButton}><MaterialCommunityIcons name="share-variant" size={16} color={C.ink} /></Pressable>}
        {record.state === "completed" && record.localUri && !record.mediaAssetId && <Pressable onPress={onSaveToGallery} hitSlop={7} style={s.actionButton} accessibilityLabel="حفظ في المعرض"><MaterialCommunityIcons name="image-plus" size={17} color={C.green} /></Pressable>}
        <Pressable onPress={onDelete} hitSlop={7} style={s.actionButton}><MaterialCommunityIcons name="trash-can-outline" size={17} color={C.red} /></Pressable>
      </View>
    </View>
  );
}

export default function HistoryScreen() {
  const records = useDownloadHistory();
  const [playing, setPlaying] = useState<string | null>(null);
  const [galleryNotice, setGalleryNotice] = useState("");
  useEffect(() => { void loadDownloadHistory(); }, []);

  const saveToGallery = async (item: DownloadRecord) => {
    if (!item.localUri) return;
    setGalleryNotice("");
    try {
      let permission = await MediaLibrary.getPermissionsAsync(false, ["video"]);
      if (!permission.granted) permission = await MediaLibrary.requestPermissionsAsync(false, ["video"]);
      if (!permission.granted) throw new Error("اسمح بإذن الفيديو من إعدادات التطبيق ثم أعد المحاولة.");
      const asset = await MediaLibrary.createAssetAsync(item.localUri);
      await updateDownload(item.id, { mediaAssetId: asset.id });
      setGalleryNotice("تم حفظ الفيديو في معرض الصور.");
    } catch (error) {
      setGalleryNotice(error instanceof Error ? `تعذر الحفظ في المعرض: ${error.message}` : "تعذر الحفظ في المعرض. تحقق من إذن الصور والفيديو.");
    }
  };

  const deleteRecord = async (item: DownloadRecord) => {
    if (item.localUri) await FileSystem.deleteAsync(item.localUri, { idempotent: true }).catch(() => undefined);
    if (item.mediaAssetId) await MediaLibrary.deleteAssetsAsync([item.mediaAssetId]).catch(() => undefined);
    await removeDownload(item.id);
  };

  return (
    <ScreenContainer edges={["top", "left", "right"]} style={{ backgroundColor: C.paper }}>
      <ScrollView contentContainerStyle={s.page} showsVerticalScrollIndicator={false}>
        <View style={s.header}><View style={s.headerMark}><MaterialCommunityIcons name="history" size={22} color={C.white} /></View><View style={{ flex: 1 }}><Text style={s.title}>سجل التنزيلات</Text><Text style={s.subtitle}>فيديوهاتك المحفوظة على هذا الجهاز</Text></View><View style={s.count}><Text style={s.countText}>{records.length}</Text></View></View>
        {records.length === 0 ? (
          <View style={s.emptyCard}>
            <View style={s.emptyIcon}><MaterialCommunityIcons name="download-box-outline" size={38} color={C.green} /></View>
            <Text style={s.emptyTitle}>لا توجد تنزيلات بعد</Text>
            <Text style={s.emptyCopy}>عند اكتمال تنزيل فيديو، ستجده هنا لتشغيله أو مشاركته أو حذفه.</Text>
          </View>
        ) : (
          <>
            <View style={s.notice}><MaterialCommunityIcons name="cellphone-check" size={18} color={C.green} /><Text style={s.noticeText}>محفوظة على جهازك فقط — يبقى السجل حتى بعد إغلاق التطبيق.</Text></View>
            {!!galleryNotice && <Text style={s.galleryNotice}>{galleryNotice}</Text>}
            {records.map((item) => <DownloadRow key={item.id} record={item} onPlay={() => setPlaying(item.localUri || null)} onDelete={() => void deleteRecord(item)} onSaveToGallery={() => void saveToGallery(item)} />)}
          </>
        )}
        <View style={s.footer}><MaterialCommunityIcons name="shield-check-outline" size={15} color={C.green} /><Text style={s.footerText}>استخدم التنزيلات للمحتوى الذي تملكه أو لديك إذن بحفظه.</Text></View>
      </ScrollView>
      {!!playing && <VideoPlayer uri={playing} onClose={() => setPlaying(null)} />}
    </ScreenContainer>
  );
}

const s = StyleSheet.create({
  page: { flexGrow: 1, paddingHorizontal: 19, paddingTop: 18, paddingBottom: 30, gap: 13 },
  header: { flexDirection: "row-reverse", alignItems: "center", gap: 12, marginBottom: 6 },
  headerMark: { width: 45, height: 45, borderRadius: 16, backgroundColor: C.dark, alignItems: "center", justifyContent: "center" },
  title: { color: C.ink, fontSize: 19, fontWeight: "800", textAlign: "right" }, subtitle: { color: C.muted, fontSize: 10, textAlign: "right", marginTop: 3 },
  count: { minWidth: 29, height: 29, borderRadius: 12, backgroundColor: C.pale, alignItems: "center", justifyContent: "center", paddingHorizontal: 7 }, countText: { color: C.green, fontSize: 12, fontWeight: "800" },
  emptyCard: { flex: 1, minHeight: 330, backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 26, alignItems: "center", justifyContent: "center", padding: 28, gap: 12 },
  emptyIcon: { width: 76, height: 76, borderRadius: 27, backgroundColor: C.pale, alignItems: "center", justifyContent: "center", marginBottom: 3 },
  emptyTitle: { color: C.ink, fontSize: 16, fontWeight: "800" }, emptyCopy: { color: C.muted, fontSize: 12, lineHeight: 19, textAlign: "center", maxWidth: 250 },
  notice: { flexDirection: "row-reverse", alignItems: "center", gap: 8, borderRadius: 13, backgroundColor: C.pale, paddingHorizontal: 11, paddingVertical: 10 }, noticeText: { flex: 1, color: C.green, fontSize: 10, textAlign: "right", lineHeight: 15 },
  item: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: C.white, borderColor: C.line, borderWidth: 1, borderRadius: 19, padding: 12, minHeight: 89 },
  itemIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" }, itemReady: { backgroundColor: C.pale }, itemPending: { backgroundColor: "#FCF0E3" },
  itemMain: { flex: 1, gap: 5 }, itemTitle: { color: C.ink, fontSize: 11, lineHeight: 16, fontWeight: "700", textAlign: "right" },
  itemMeta: { flexDirection: "row-reverse", alignItems: "center", gap: 5 }, metaText: { color: C.muted, fontSize: 9 }, metaDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: "#A5B0AC" },
  itemState: { gap: 3 }, tinyTrack: { height: 4, borderRadius: 5, backgroundColor: "#E4ECE6", overflow: "hidden" }, tinyFill: { height: 4, backgroundColor: C.green, alignSelf: "flex-end" }, stateText: { color: C.green, fontSize: 9, textAlign: "right" },
  doneText: { color: C.green, fontSize: 9, textAlign: "right" }, failedText: { color: C.red, fontSize: 9, textAlign: "right" }, galleryNotice: { color: C.green, fontSize: 11, lineHeight: 17, textAlign: "right", backgroundColor: C.pale, padding: 10, borderRadius: 12 },
  actions: { flexDirection: "row", alignItems: "center", gap: 4 }, actionButton: { width: 29, height: 29, borderRadius: 10, backgroundColor: "#F3F6F3", alignItems: "center", justifyContent: "center" },
  footer: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 8 }, footerText: { color: C.muted, fontSize: 9 },
  playerScreen: { flex: 1, backgroundColor: "#061312", justifyContent: "center" }, closePlayer: { position: "absolute", top: 45, right: 20, zIndex: 2, width: 42, height: 42, borderRadius: 21, backgroundColor: "#FFFFFF24", alignItems: "center", justifyContent: "center" }, video: { width: "100%", height: "70%" },
});
