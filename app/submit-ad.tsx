import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { ScreenContainer } from "@/components/screen-container";
import { submitUserAdRequest, uploadPublicAdMedia } from "@/lib/app-control";
import {
  AD_ACCENT_COLORS,
  AD_CONTENT_TYPES,
  AD_DURATION_PRESETS,
  buildWhatsAppSubmissionMessage,
  clampDurationDays,
  DEFAULT_ADVERTISER_WHATSAPP,
  formatDurationDaysLabel,
  normalizeWhatsAppDigits,
  type AdContentType,
  type AdSubmissionItem,
} from "@/shared/app-control";
import { checkContentSafety } from "@/shared/content-safety";

const C = {
  ink: "#152F35",
  muted: "#6F8180",
  paper: "#F4F6F4",
  white: "#FFFFFF",
  line: "#E1E9E4",
  green: "#15866D",
  greenDark: "#0F6656",
  mint: "#E6F4EE",
  wa: "#16A34A",
  danger: "#B42318",
  warnBg: "#FEF3C7",
  warnText: "#92400E",
};

export default function SubmitAdScreen() {
  const router = useRouter();
  const pickingRef = useRef(false);
  const [adType, setAdType] = useState<AdContentType>("banner");
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [fullDescription, setFullDescription] = useState("");
  const [advertiserName, setAdvertiserName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [accentColor, setAccentColor] = useState<string>(AD_ACCENT_COLORS[0].value);
  const [banners, setBanners] = useState<string[]>([]);
  const [flashMediaUrl, setFlashMediaUrl] = useState("");
  const [selectedDays, setSelectedDays] = useState<number>(7);
  const [customDaysInput, setCustomDaysInput] = useState("");
  const [useCustomDays, setUseCustomDays] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [uploadNote, setUploadNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<AdSubmissionItem | null>(null);

  const effectiveDays = useCustomDays ? clampDurationDays(customDaysInput, 7) : selectedDays;

  const goBackSafely = () => {
    try {
      if (router.canGoBack()) router.back();
      else router.replace("/" as never);
    } catch {
      router.replace("/" as never);
    }
  };

  const pickImages = async () => {
    if (pickingRef.current || uploading) return;
    pickingRef.current = true;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: "image/*",
        multiple: adType === "banner",
        copyToCacheDirectory: false,
        base64: false,
      });
      if (res.canceled || !Array.isArray(res.assets) || res.assets.length === 0) return;
      setUploading(true);
      setUploadNote("جارٍ التحقق من الصورة ورفعها…");
      const uploadedUrls: string[] = [];
      let lastError = "";
      for (const asset of res.assets.slice(0, adType === "banner" ? 4 : 1)) {
        if (!asset?.uri) continue;
        const up = await uploadPublicAdMedia(asset.uri, asset.name, asset.size, asset.mimeType);
        if (up.url) uploadedUrls.push(up.url);
        else if (up.error) lastError = up.error;
      }
      if (uploadedUrls.length > 0) {
        setBanners((prev) => Array.from(new Set([...prev, ...uploadedUrls])).slice(0, 6));
        setUploadNote(`تم رفع ${uploadedUrls.length} صورة بنجاح ✓`);
      } else {
        setUploadNote("");
        Alert.alert("تنبيه", lastError || "تعذّر رفع الصورة. تأكد أن حجمها أقل من 8 ميجابايت.");
      }
    } catch {
      setUploadNote("");
      Alert.alert("تنبيه", "تعذّر فتح منتقي الصور على هذا الهاتف. أعد المحاولة.");
    } finally {
      pickingRef.current = false;
      setUploading(false);
    }
  };

  const pickVideo = async () => {
    if (pickingRef.current || uploading) return;
    pickingRef.current = true;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: "video/*",
        multiple: false,
        copyToCacheDirectory: false,
        base64: false,
      });
      if (res.canceled || !Array.isArray(res.assets) || !res.assets[0]?.uri) return;
      const asset = res.assets[0];
      if (typeof asset.size === "number" && asset.size > 8 * 1024 * 1024) {
        const mb = (asset.size / (1024 * 1024)).toFixed(1);
        Alert.alert(
          "الفيديو أكبر من الحد المسموح",
          `حجم الفيديو المختار ${mb} ميجابايت، والحد الأقصى للرفع المباشر هو 8 ميجابايت.\nاختر فيديو أقصر أو الصق رابط الفيديو المباشر بالأسفل.`,
        );
        return;
      }
      setUploading(true);
      setUploadNote("جارٍ رفع الفيديو الإعلاني…");
      const up = await uploadPublicAdMedia(asset.uri, asset.name, asset.size, asset.mimeType);
      if (up.url) {
        setFlashMediaUrl(up.url);
        setUploadNote("تم رفع الفيديو الإعلاني بنجاح ✓");
      } else {
        setUploadNote("");
        Alert.alert("تنبيه", up.error || "تعذّر رفع الفيديو (الحد الأقصى 8 ميجابايت).");
      }
    } catch {
      setUploadNote("");
      Alert.alert("تنبيه", "تعذّر فتح منتقي الفيديو على هذا الهاتف. أعد المحاولة أو الصق رابط الفيديو.");
    } finally {
      pickingRef.current = false;
      setUploading(false);
    }
  };

  const handleSubmit = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      Alert.alert("تنبيه", "يرجى إدخال عنوان الإعلان أولًا.");
      return;
    }
    if (useCustomDays) {
      const parsed = Number.parseInt(customDaysInput.trim(), 10);
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > 365) {
        Alert.alert("تنبيه", "أدخل عدد أيام صحيح بين 1 و 365.");
        return;
      }
    }
    if ((adType === "banner" || adType === "image") && banners.length === 0) {
      Alert.alert("تنبيه", "يرجى رفع صورة أو بنر الإعلان أولًا (أو اختر نوع «إعلان نصي»).");
      return;
    }
    if (adType === "video" && !flashMediaUrl.trim()) {
      Alert.alert("تنبيه", "يرجى رفع فيديو الإعلان أولًا (أو لصق رابط الفيديو).");
      return;
    }

    const safety = checkContentSafety({
      url: targetUrl.trim(),
      title: cleanTitle,
      description: `${subtitle.trim()} ${fullDescription.trim()}`,
      uploader: advertiserName.trim(),
    });
    if (safety.blocked) {
      Alert.alert("غير مسموح", safety.reason || "محتوى الإعلان غير مناسب.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitUserAdRequest({
        adType,
        title: cleanTitle,
        subtitle: subtitle.trim(),
        fullDescription: fullDescription.trim(),
        advertiserName: advertiserName.trim(),
        contactPhone: contactPhone.trim(),
        targetUrl: targetUrl.trim(),
        promoCode: promoCode.trim(),
        accentColor,
        banners: adType === "text" ? [] : banners,
        flashMediaUrl: adType === "video" ? flashMediaUrl.trim() : "",
        requestedDays: effectiveDays,
      });
      if (!res.ok || !res.submission) {
        Alert.alert("تعذّر الإرسال", res.error || "حدث خطأ أثناء إرسال الإعلان. حاول مجددًا.");
        return;
      }
      setSubmitted(res.submission);
    } finally {
      setSubmitting(false);
    }
  };

  const openAdminWhatsApp = (sub: AdSubmissionItem) => {
    const digits = normalizeWhatsAppDigits(DEFAULT_ADVERTISER_WHATSAPP);
    const msg = encodeURIComponent(buildWhatsAppSubmissionMessage(sub));
    void Linking.openURL(`https://wa.me/${digits}?text=${msg}`).catch(() => {
      Alert.alert("واتساب", `تواصل معنا عبر الرقم: ${DEFAULT_ADVERTISER_WHATSAPP}`);
    });
  };

  return (
    <ScreenContainer edges={["top", "left", "right", "bottom"]} style={{ flex: 1, backgroundColor: C.paper }}>
      <View style={s.topBar}>
        <Pressable onPress={goBackSafely} style={s.backBtn}>
          <MaterialCommunityIcons name="arrow-right" size={20} color={C.ink} />
        </Pressable>
        <View style={s.topCopy}>
          <Text style={s.topTitle}>أضف إعلانك داخل التطبيق</Text>
          <Text style={s.topSub}>لا يظهر للمستخدمين إلا بعد موافقة المسؤول عبر واتساب</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {submitted ? (
          <View style={s.successCard}>
            <View style={s.successIcon}>
              <MaterialCommunityIcons name="check-decagram" size={44} color={C.green} />
            </View>
            <Text style={s.successTitle}>تم إرسال إعلانك بنجاح!</Text>
            <Text style={s.successDesc}>
              رقم الطلب: <Text style={s.bold}>{submitted.id}</Text>
              {"\n"}
              المدة المطلوبة: <Text style={s.bold}>{formatDurationDaysLabel(submitted.requestedDays)}</Text>
              {"\n\n"}
              إعلانك الآن <Text style={s.bold}>قيد المراجعة</Text> ولن يظهر للمستخدمين إلا بعد إرسال رسالة للمسؤول على الواتساب والموافقة عليه.
            </Text>

            <Pressable onPress={() => openAdminWhatsApp(submitted)} style={s.waBtn}>
              <MaterialCommunityIcons name="whatsapp" size={22} color={C.white} />
              <Text style={s.waBtnText}>إرسال الطلب على واتساب للموافقة</Text>
            </Pressable>

            <Text style={s.waPhoneHint}>رقم المسؤول: {DEFAULT_ADVERTISER_WHATSAPP}</Text>

            <Pressable onPress={goBackSafely} style={s.secondaryBtn}>
              <Text style={s.secondaryBtnText}>العودة للرئيسية</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={s.noticeBox}>
              <MaterialCommunityIcons name="shield-check-outline" size={18} color={C.warnText} />
              <Text style={s.noticeText}>
                اختر نوع الإعلان والمدة المطلوبة وأرسله. بعد الإرسال ستظهر لك رسالة جاهزة لإرسالها إلى واتساب المسؤول للموافقة وتفعيل النشر.
              </Text>
            </View>

            <View style={s.card}>
              <Text style={s.sectionTitle}>1. اختر نوع الإعلان</Text>
              <View style={s.typeGrid}>
                {AD_CONTENT_TYPES.map((item) => {
                  const active = adType === item.value;
                  return (
                    <Pressable
                      key={item.value}
                      onPress={() => {
                        setAdType(item.value);
                        setUploadNote("");
                      }}
                      style={[s.typeCard, active && s.typeCardActive]}
                    >
                      <MaterialCommunityIcons
                        name={item.icon as never}
                        size={20}
                        color={active ? C.white : C.greenDark}
                      />
                      <Text style={[s.typeText, active && s.typeTextActive]}>{item.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={s.card}>
              <Text style={s.sectionTitle}>2. مدة ظهور الإعلان</Text>
              <View style={s.chipRow}>
                {AD_DURATION_PRESETS.map((preset) => {
                  const active = !useCustomDays && selectedDays === preset.days;
                  return (
                    <Pressable
                      key={preset.days}
                      onPress={() => {
                        setUseCustomDays(false);
                        setSelectedDays(preset.days);
                      }}
                      style={[s.choiceChip, active && s.choiceChipActive]}
                    >
                      <Text style={[s.choiceText, active && s.choiceTextActive]}>{preset.label}</Text>
                    </Pressable>
                  );
                })}
                <Pressable
                  onPress={() => setUseCustomDays(true)}
                  style={[s.choiceChip, useCustomDays && s.choiceChipActive]}
                >
                  <Text style={[s.choiceText, useCustomDays && s.choiceTextActive]}>تحديد عدد أيام</Text>
                </Pressable>
              </View>
              {useCustomDays && (
                <TextInput
                  value={customDaysInput}
                  onChangeText={setCustomDaysInput}
                  placeholder="أدخل عدد الأيام (مثال: 5 أو 10 أو 45)"
                  keyboardType="number-pad"
                  style={s.input}
                  textAlign="right"
                />
              )}
              <Text style={s.helperText}>المدة المختارة: {formatDurationDaysLabel(effectiveDays)}</Text>
            </View>

            <View style={s.card}>
              <Text style={s.sectionTitle}>3. تفاصيل الإعلان</Text>
              <Text style={s.label}>عنوان الإعلان *</Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="مثال: خصم 30% على جميع المنتجات"
                style={s.input}
                textAlign="right"
              />

              <Text style={s.label}>وصف مختصر</Text>
              <TextInput
                value={subtitle}
                onChangeText={setSubtitle}
                placeholder="سطر سريع يظهر أسفل العنوان"
                style={s.input}
                textAlign="right"
              />

              <Text style={s.label}>التفاصيل الكاملة للإعلان</Text>
              <TextInput
                value={fullDescription}
                onChangeText={setFullDescription}
                placeholder="اكتب كل تفاصيل العرض أو الخدمة وطريقة التواصل..."
                multiline
                numberOfLines={4}
                style={[s.input, s.multiline]}
                textAlign="right"
                textAlignVertical="top"
              />

              <Text style={s.label}>لون خلفية الإعلان</Text>
              <View style={s.chipRow}>
                {AD_ACCENT_COLORS.map((col) => (
                  <Pressable
                    key={col.value}
                    onPress={() => setAccentColor(col.value)}
                    style={[
                      s.colorPick,
                      { backgroundColor: col.value },
                      accentColor === col.value && s.colorPickActive,
                    ]}
                  />
                ))}
              </View>
            </View>

            {(adType === "banner" || adType === "image") && (
              <View style={s.card}>
                <Text style={s.sectionTitle}>
                  4. رفع {adType === "banner" ? "بنر إعلاني (حتى 4 صور)" : "صورة الإعلان"}
                </Text>
                <Pressable disabled={uploading} onPress={() => void pickImages()} style={s.uploadBtn}>
                  {uploading ? (
                    <ActivityIndicator size="small" color={C.greenDark} />
                  ) : (
                    <MaterialCommunityIcons name="image-plus" size={18} color={C.greenDark} />
                  )}
                  <Text style={s.uploadBtnText}>
                    {uploading ? "جارٍ الرفع إلى السيرفر…" : `اختيار ${adType === "banner" ? "بنر / صور" : "صورة"} من الهاتف`}
                  </Text>
                </Pressable>
                {!!uploadNote && <Text style={s.uploadNote}>{uploadNote}</Text>}
                {banners.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.thumbsRow}>
                    {banners.map((uri, i) => (
                      <View key={`${uri}-${i}`} style={s.thumbWrap}>
                        <Image source={{ uri }} style={s.thumb} contentFit="cover" />
                        <Pressable
                          onPress={() => setBanners((prev) => prev.filter((_, idx) => idx !== i))}
                          style={s.thumbDel}
                        >
                          <MaterialCommunityIcons name="close" size={12} color={C.white} />
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                )}
              </View>
            )}

            {adType === "video" && (
              <View style={s.card}>
                <Text style={s.sectionTitle}>4. رفع فيديو الإعلان (بحد أقصى 8 ميجابايت)</Text>
                <Pressable disabled={uploading} onPress={() => void pickVideo()} style={s.uploadBtn}>
                  {uploading ? (
                    <ActivityIndicator size="small" color={C.greenDark} />
                  ) : (
                    <MaterialCommunityIcons name="video-plus-outline" size={18} color={C.greenDark} />
                  )}
                  <Text style={s.uploadBtnText}>
                    {uploading ? "جارٍ رفع الفيديو…" : "اختيار فيديو من الهاتف"}
                  </Text>
                </Pressable>
                <Text style={s.label}>أو رابط فيديو مباشر (https://...mp4)</Text>
                <TextInput
                  value={flashMediaUrl}
                  onChangeText={setFlashMediaUrl}
                  placeholder="https://.../ad.mp4"
                  autoCapitalize="none"
                  style={s.input}
                  textAlign="left"
                />
                {!!uploadNote && <Text style={s.uploadNote}>{uploadNote}</Text>}
                {!!flashMediaUrl && (
                  <Pressable
                    onPress={() => {
                      setFlashMediaUrl("");
                      setUploadNote("");
                    }}
                    style={{ alignSelf: "flex-end", paddingVertical: 4, paddingHorizontal: 8 }}
                  >
                    <Text style={{ color: C.danger, fontSize: 11.5, fontWeight: "700" }}>إزالة الفيديو المرفق</Text>
                  </Pressable>
                )}
              </View>
            )}

            <View style={s.card}>
              <Text style={s.sectionTitle}>بيانات المعلن والتواصل</Text>
              <Text style={s.label}>اسمك أو اسم المتجر / المؤسسة</Text>
              <TextInput
                value={advertiserName}
                onChangeText={setAdvertiserName}
                placeholder="مثال: متجر النخبة"
                style={s.input}
                textAlign="right"
              />
              <Text style={s.label}>رقم واتساب / هاتف للتواصل معك</Text>
              <TextInput
                value={contactPhone}
                onChangeText={setContactPhone}
                placeholder="05... أو +2010..."
                keyboardType="phone-pad"
                style={s.input}
                textAlign="left"
              />
              <Text style={s.label}>رابط موقعك أو صفحتك (اختياري)</Text>
              <TextInput
                value={targetUrl}
                onChangeText={setTargetUrl}
                placeholder="https://..."
                autoCapitalize="none"
                style={s.input}
                textAlign="left"
              />
              <Text style={s.label}>كود خصم (اختياري)</Text>
              <TextInput
                value={promoCode}
                onChangeText={setPromoCode}
                placeholder="مثال: SAVE20"
                autoCapitalize="characters"
                style={s.input}
                textAlign="left"
              />
            </View>

            <Pressable
              disabled={submitting || uploading}
              onPress={() => void handleSubmit()}
              style={[s.submitBtn, (submitting || uploading) && { opacity: 0.6 }]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={C.white} />
              ) : (
                <MaterialCommunityIcons name="send-check-outline" size={20} color={C.white} />
              )}
              <Text style={s.submitBtnText}>
                {submitting ? "جارٍ إرسال الطلب…" : "إرسال الإعلان للمراجعة والموافقة"}
              </Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </ScreenContainer>
  );
}

const s = StyleSheet.create({
  topBar: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: C.white,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#EEF4F0",
    alignItems: "center",
    justifyContent: "center",
  },
  topCopy: { flex: 1 },
  topTitle: { color: C.ink, fontSize: 15, fontWeight: "800", textAlign: "right" },
  topSub: { color: C.muted, fontSize: 10.5, textAlign: "right" },
  page: { padding: 14, gap: 12, paddingBottom: 34 },
  noticeBox: {
    flexDirection: "row-reverse",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: C.warnBg,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  noticeText: { flex: 1, color: C.warnText, fontSize: 11.5, lineHeight: 17, textAlign: "right", fontWeight: "600" },
  card: {
    backgroundColor: C.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.line,
    padding: 13,
    gap: 8,
  },
  sectionTitle: { color: C.ink, fontSize: 13, fontWeight: "800", textAlign: "right" },
  label: { color: C.ink, fontSize: 11.5, fontWeight: "700", textAlign: "right", marginTop: 2 },
  helperText: { color: C.greenDark, fontSize: 11, fontWeight: "700", textAlign: "right" },
  input: {
    borderWidth: 1,
    borderColor: "#C8D9D0",
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
    color: C.ink,
    backgroundColor: "#FAFDFB",
  },
  multiline: { minHeight: 86 },
  typeGrid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
  typeCard: {
    width: "48%",
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1.2,
    borderColor: "#C5DDD1",
    backgroundColor: "#F2F9F5",
    borderRadius: 12,
    paddingVertical: 11,
  },
  typeCardActive: { backgroundColor: C.green, borderColor: C.green },
  typeText: { color: C.greenDark, fontSize: 12, fontWeight: "800" },
  typeTextActive: { color: C.white },
  chipRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 7 },
  choiceChip: {
    borderWidth: 1,
    borderColor: "#C6DBD0",
    backgroundColor: "#F4F9F6",
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  choiceChipActive: { backgroundColor: C.green, borderColor: C.green },
  choiceText: { color: C.greenDark, fontSize: 11.5, fontWeight: "700" },
  choiceTextActive: { color: C.white },
  colorPick: { width: 30, height: 30, borderRadius: 15 },
  colorPickActive: { borderWidth: 3, borderColor: "#152F35" },
  uploadBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: C.mint,
    borderWidth: 1,
    borderColor: "#B7DFCE",
    borderRadius: 12,
    paddingVertical: 12,
  },
  uploadBtnText: { color: C.greenDark, fontSize: 12.5, fontWeight: "800" },
  uploadNote: { color: C.greenDark, fontSize: 11, fontWeight: "700", textAlign: "right" },
  thumbsRow: { gap: 8, paddingVertical: 4 },
  thumbWrap: { width: 82, height: 64, borderRadius: 10, overflow: "hidden", position: "relative" },
  thumb: { width: "100%", height: "100%" },
  thumbDel: {
    position: "absolute",
    top: 4,
    right: 4,
    backgroundColor: "rgba(0,0,0,0.65)",
    borderRadius: 10,
    padding: 3,
  },
  submitBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: C.green,
    borderRadius: 14,
    paddingVertical: 14,
  },
  submitBtnText: { color: C.white, fontSize: 14, fontWeight: "800" },
  successCard: {
    backgroundColor: C.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.line,
    padding: 20,
    alignItems: "center",
    gap: 12,
  },
  successIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: C.mint,
    alignItems: "center",
    justifyContent: "center",
  },
  successTitle: { color: C.ink, fontSize: 18, fontWeight: "800", textAlign: "center" },
  successDesc: { color: C.muted, fontSize: 13, lineHeight: 22, textAlign: "center" },
  bold: { color: C.ink, fontWeight: "800" },
  waBtn: {
    width: "100%",
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: C.wa,
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 4,
  },
  waBtnText: { color: C.white, fontSize: 14, fontWeight: "800" },
  waPhoneHint: { color: C.muted, fontSize: 12, fontWeight: "700" },
  secondaryBtn: {
    width: "100%",
    backgroundColor: "#EEF4F0",
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: "center",
  },
  secondaryBtnText: { color: C.ink, fontSize: 13, fontWeight: "700" },
});
