import { useCallback, useEffect, useState } from "react";
import { Alert, BackHandler, Linking, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import * as Updates from "expo-updates";
import * as WebBrowser from "expo-web-browser";
import { SafeAreaView } from "react-native-safe-area-context";
import { AdBanner } from "@/components/ad-banner";
import {
  approveAdSubmission,
  changeAdminPin,
  deleteAdSubmission,
  fetchPendingAdSubmissions,
  fetchRemoteAppControlConfig,
  getCachedAppControlConfig,
  getControlApiBaseUrl,
  getRemoteSyncStatus,
  loadAppControlConfig,
  resetAdminControlConfig,
  saveAdminControlConfig,
  subscribeAppControlConfig,
  subscribeRemoteSyncStatus,
  uploadAdMediaFile,
  type RemoteSyncStatus,
} from "@/lib/app-control";
import { isAdminEdition } from "@/lib/app-edition";
import { applyAvailableUpdate } from "@/lib/app-update";
import {
  AD_ACCENT_COLORS,
  AD_CONTENT_TYPES,
  AD_DURATION_PRESETS,
  AD_FLASH_STYLES,
  adContentTypeLabel,
  clampDurationDays,
  computeExpiresAtIso,
  DEFAULT_ADVERTISER_WHATSAPP,
  formatDurationDaysLabel,
  normalizeWhatsAppDigits,
  remainingAdTimeLabel,
  type AdBannerItem,
  type AdContentType,
  type AdFlashStyle,
  type AdOpenMode,
  type AdSubmissionItem,
  type AppControlConfig,
  type CustomShortcutItem,
  type SupportedPlatformKey,
} from "@/shared/app-control";

const C = {
  ink: "#152F35",
  muted: "#6F8180",
  paper: "#F4F6F4",
  white: "#FFFFFF",
  line: "#E1E9E4",
  green: "#15866D",
  greenDark: "#0F6656",
  mint: "#E6F4EE",
  danger: "#B42318",
  dangerBg: "#FEECEB",
};

type AdminTab = "requests" | "ads" | "items" | "app" | "security";

const PLATFORM_KEYS: SupportedPlatformKey[] = ["YouTube", "TikTok", "Instagram", "Facebook", "X"];
const SHORTCUT_ICONS = [
  { label: "نجمة", value: "star-outline" },
  { label: "إعلان", value: "bullhorn-outline" },
  { label: "واتساب", value: "whatsapp" },
  { label: "تليجرام", value: "send-outline" },
  { label: "رابط", value: "web" },
] as const;

export default function AdminPanelScreen() {
  const router = useRouter();
  const adminEdition = isAdminEdition();
  const [tab, setTab] = useState<AdminTab>("requests");
  const [draft, setDraft] = useState<AppControlConfig>(getCachedAppControlConfig);
  const [pendingSubmissions, setPendingSubmissions] = useState<AdSubmissionItem[]>([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [mediaUploadNote, setMediaUploadNote] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [statusIsWarning, setStatusIsWarning] = useState(false);
  const [syncStatus, setSyncStatus] = useState<RemoteSyncStatus>(getRemoteSyncStatus);
  const [checkingOta, setCheckingOta] = useState(false);

  // Ad Editor Modal State
  const [adModalOpen, setAdModalOpen] = useState(false);
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [approvingSubId, setApprovingSubId] = useState<string | null>(null);
  const [adType, setAdType] = useState<AdContentType>("banner");
  const [adDurationDays, setAdDurationDays] = useState<number>(7);
  const [adPermanent, setAdPermanent] = useState<boolean>(true);
  const [adUseCustomDays, setAdUseCustomDays] = useState<boolean>(false);
  const [adCustomDays, setAdCustomDays] = useState<string>("");
  const [adTitle, setAdTitle] = useState("");
  const [adSubtitle, setAdSubtitle] = useState("");
  const [adFullDescription, setAdFullDescription] = useState("");
  const [adAdvertiserName, setAdAdvertiserName] = useState("");
  const [adPromoCode, setAdPromoCode] = useState("");
  const [adContactPhone, setAdContactPhone] = useState("");
  const [adCta, setAdCta] = useState("");
  const [adTargetUrl, setAdTargetUrl] = useState("");
  const [adBannerDraftUrl, setAdBannerDraftUrl] = useState("");
  const [adBanners, setAdBanners] = useState<string[]>([]);
  const [adFlashMediaUrl, setAdFlashMediaUrl] = useState("");
  const [adFlashStyle, setAdFlashStyle] = useState<AdFlashStyle>("pulse");
  const [adOpenMode, setAdOpenMode] = useState<AdOpenMode>("landing");
  const [adBadge, setAdBadge] = useState("إعلان");
  const [adAccent, setAdAccent] = useState<string>(AD_ACCENT_COLORS[0].value);
  const [adPlacement, setAdPlacement] = useState<"top" | "bottom">("top");

  // Custom Item Editor Modal State
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemTitle, setItemTitle] = useState("");
  const [itemSubtitle, setItemSubtitle] = useState("");
  const [itemUrl, setItemUrl] = useState("");
  const [itemIcon, setItemIcon] = useState("star-outline");

  // Security PIN State
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");

  const refreshSubmissions = async () => {
    setLoadingSubmissions(true);
    try {
      const res = await fetchPendingAdSubmissions();
      if (res.ok) setPendingSubmissions(res.submissions);
    } finally {
      setLoadingSubmissions(false);
    }
  };

  useEffect(() => {
    if (!adminEdition) {
      router.replace("/" as never);
      return;
    }
    const unsub = subscribeAppControlConfig((cfg) => setDraft(cfg));
    const unsubSync = subscribeRemoteSyncStatus((st) => setSyncStatus(st));
    void loadAppControlConfig().then(() => fetchRemoteAppControlConfig());
    void fetchPendingAdSubmissions().then((res) => {
      if (res.ok) setPendingSubmissions(res.submissions);
    });
    return () => {
      unsub();
      unsubSync();
    };
  }, [adminEdition, router]);

  const goBackSafely = useCallback(() => {
    try {
      if (router.canGoBack()) router.back();
      else router.replace("/" as never);
    } catch {
      router.replace("/" as never);
    }
  }, [router]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (adModalOpen) {
        setAdModalOpen(false);
        return true;
      }
      if (itemModalOpen) {
        setItemModalOpen(false);
        return true;
      }
      goBackSafely();
      return true;
    });
    return () => sub.remove();
  }, [adModalOpen, goBackSafely, itemModalOpen]);

  const handleManualOtaCheck = async () => {
    if (checkingOta) return;
    setCheckingOta(true);
    setStatusIsWarning(false);
    setStatusMsg("جارٍ فحص تحديثات تطبيق الإدارة...");
    try {
      const outcome = await applyAvailableUpdate(Updates, () => {
        setStatusMsg("تم تنزيل التحديث الجديد، جارٍ إعادة التشغيل الآن...");
      });
      if (outcome === "up-to-date") {
        setStatusMsg("تطبيق الإدارة يعمل بالفعل على أحدث نسخة ✓");
      } else if (outcome === "disabled") {
        setStatusIsWarning(true);
        setStatusMsg("التحديث التلقائي متاح في نسخة APK المثبتة فقط.");
      } else if (outcome === "failed") {
        setStatusIsWarning(true);
        setStatusMsg("تعذّر جلب التحديث الآن — تأكد من الإنترنت وحاول بعد لحظات.");
      }
    } finally {
      setCheckingOta(false);
    }
  };

  if (!adminEdition) return null;

  const persistConfig = async (next: AppControlConfig, message = "تم حفظ التغييرات") => {
    setSaving(true);
    setStatusMsg("");
    setStatusIsWarning(false);
    try {
      const res = await saveAdminControlConfig(next);
      setDraft(res.config);
      if (res.syncedRemote) {
        setStatusIsWarning(false);
        setStatusMsg(`${message} ونُشر على السيرفر ليظهر للمستخدمين فورًا ✓`);
      } else {
        setStatusIsWarning(true);
        setStatusMsg(
          `⚠️ ${message} على جهاز المسؤول فقط — لم يصل لتطبيق المستخدمين لأن سيرفر النشر غير محدّث بعد.`,
        );
      }
    } catch {
      setStatusIsWarning(true);
      setStatusMsg("تعذّر حفظ التعديلات.");
    } finally {
      setSaving(false);
    }
  };

  const openNewAd = () => {
    setEditingAdId(null);
    setApprovingSubId(null);
    setAdType("banner");
    setAdDurationDays(7);
    setAdPermanent(true);
    setAdUseCustomDays(false);
    setAdCustomDays("");
    setAdTitle("");
    setAdSubtitle("");
    setAdFullDescription("");
    setAdAdvertiserName("");
    setAdPromoCode("");
    setAdContactPhone(DEFAULT_ADVERTISER_WHATSAPP);
    setAdCta("عرض الإعلان");
    setAdTargetUrl("");
    setAdBannerDraftUrl("");
    setAdBanners([]);
    setAdFlashMediaUrl("");
    setAdFlashStyle("pulse");
    setAdOpenMode("landing");
    setAdBadge("إعلان");
    setAdAccent(AD_ACCENT_COLORS[0].value);
    setAdPlacement("top");
    setMediaUploadNote("");
    setAdModalOpen(true);
  };

  const openEditAd = (ad: AdBannerItem) => {
    setEditingAdId(ad.id);
    setApprovingSubId(null);
    setAdType(ad.adType || "banner");
    if (ad.durationDays && ad.durationDays > 0) {
      setAdPermanent(false);
      const isPreset = AD_DURATION_PRESETS.some((p) => p.days === ad.durationDays);
      setAdUseCustomDays(!isPreset);
      setAdDurationDays(ad.durationDays);
      setAdCustomDays(isPreset ? "" : String(ad.durationDays));
    } else {
      setAdPermanent(true);
      setAdUseCustomDays(false);
      setAdDurationDays(7);
      setAdCustomDays("");
    }
    setAdTitle(ad.title);
    setAdSubtitle(ad.subtitle);
    setAdFullDescription(ad.fullDescription || "");
    setAdAdvertiserName(ad.advertiserName || "");
    setAdPromoCode(ad.promoCode || "");
    setAdContactPhone(ad.contactPhone || "");
    setAdCta(ad.ctaText);
    setAdTargetUrl(ad.targetUrl);
    setAdBannerDraftUrl("");
    const existingBanners = Array.from(
      new Set([...(ad.banners || []), ...(ad.imageUrl ? [ad.imageUrl] : [])].filter(Boolean)),
    );
    setAdBanners(existingBanners);
    setAdFlashMediaUrl(ad.flashMediaUrl || "");
    setAdFlashStyle(ad.flashStyle || "pulse");
    setAdOpenMode(ad.openMode || "landing");
    setAdBadge(ad.badgeText);
    setAdAccent(ad.accentColor);
    setAdPlacement(ad.placement);
    setMediaUploadNote("");
    setAdModalOpen(true);
  };

  const openReviewSubmission = (sub: AdSubmissionItem) => {
    setEditingAdId(null);
    setApprovingSubId(sub.id);
    setAdType(sub.adType);
    const days = clampDurationDays(sub.requestedDays, 7);
    const isPreset = AD_DURATION_PRESETS.some((p) => p.days === days);
    setAdPermanent(false);
    setAdUseCustomDays(!isPreset);
    setAdDurationDays(days);
    setAdCustomDays(isPreset ? "" : String(days));
    setAdTitle(sub.title);
    setAdSubtitle(sub.subtitle);
    setAdFullDescription(sub.fullDescription);
    setAdAdvertiserName(sub.advertiserName);
    setAdPromoCode(sub.promoCode);
    setAdContactPhone(sub.contactPhone);
    setAdCta("عرض الإعلان");
    setAdTargetUrl(sub.targetUrl);
    setAdBannerDraftUrl("");
    setAdBanners(sub.banners || []);
    setAdFlashMediaUrl(sub.flashMediaUrl || "");
    setAdFlashStyle("pulse");
    setAdOpenMode("landing");
    setAdBadge(adContentTypeLabel(sub.adType));
    setAdAccent(sub.accentColor || AD_ACCENT_COLORS[0].value);
    setAdPlacement("top");
    setMediaUploadNote("");
    setAdModalOpen(true);
  };

  const rejectSubmission = (subId: string) => {
    Alert.alert("رفض وحذف الطلب", "هل تريد حذف طلب الإعلان نهائيًا دون نشره؟", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "حذف الطلب",
        style: "destructive",
        onPress: () => {
          void deleteAdSubmission(subId).then((res) => {
            if (res.ok) {
              setPendingSubmissions((prev) => prev.filter((item) => item.id !== subId));
              setStatusIsWarning(false);
              setStatusMsg("تم رفض وحذف طلب الإعلان ✓");
            } else {
              setStatusIsWarning(true);
              setStatusMsg(res.error || "تعذّر حذف الطلب.");
            }
          });
        },
      },
    ]);
  };

  const quickApproveSubmission = (sub: AdSubmissionItem, days: number) => {
    setSaving(true);
    void approveAdSubmission(sub.id, {
      durationDays: days,
      permanent: false,
      placement: "top",
    }).then((res) => {
      setSaving(false);
      if (res.ok) {
        setPendingSubmissions((prev) => prev.filter((item) => item.id !== sub.id));
        setStatusIsWarning(false);
        setStatusMsg(`تمت الموافقة ونشر الإعلان لمدة ${formatDurationDaysLabel(days)} ✓`);
      } else {
        setStatusIsWarning(true);
        setStatusMsg(res.error || "تعذّر نشر الإعلان.");
      }
    });
  };

  const applyStorePreset = () => {
    if (!adTitle.trim()) setAdTitle("عرض مميز للمتاجر والمؤسسات");
    if (!adSubtitle.trim()) setAdSubtitle("اضغط لمشاهدة البانر والخصومات كاملة");
    if (!adFullDescription.trim()) {
      setAdFullDescription(
        "عرض خاص مقدم عبر تطبيق عواد تحميل.\n\n• جودة عالية وخدمة عملاء متواصلة.\n• تواصل معنا مباشرة عبر واتساب أو زر الموقع بالأسفل.",
      );
    }
    if (!adContactPhone.trim()) setAdContactPhone(DEFAULT_ADVERTISER_WHATSAPP);
    setAdBadge("متجر / مؤسسة");
    setAdCta("شاهد العرض");
    setAdFlashStyle("pulse");
    setAdOpenMode("landing");
  };

  const addBannerUrlToDraft = () => {
    const clean = adBannerDraftUrl.trim();
    if (!clean) return;
    if (!/^https?:\/\//i.test(clean)) {
      Alert.alert("تنبيه", "أدخل رابط صورة صحيح يبدأ بـ https:// أو http://");
      return;
    }
    setAdBanners((prev) => Array.from(new Set([...prev, clean])).slice(0, 10));
    setAdBannerDraftUrl("");
  };

  const pickBannerImagesFromPhone = async () => {
    if (uploadingMedia) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: "image/*",
        multiple: true,
        copyToCacheDirectory: false,
        base64: false,
      });
      if (res.canceled || !Array.isArray(res.assets) || res.assets.length === 0) return;
      setUploadingMedia(true);
      setMediaUploadNote("جارٍ رفع الصور…");
      const stored: string[] = [];
      let remoteCount = 0;
      let lastError = "";
      for (const asset of res.assets.slice(0, 6)) {
        if (!asset?.uri) continue;
        const uploaded = await uploadAdMediaFile(asset.uri, asset.name, asset.size, asset.mimeType);
        if (uploaded.url) stored.push(uploaded.url);
        else if (uploaded.error) lastError = uploaded.error;
        if (uploaded.uploadedRemote) remoteCount += 1;
      }
      if (stored.length > 0) {
        setAdBanners((prev) => Array.from(new Set([...prev, ...stored])).slice(0, 10));
        setMediaUploadNote(
          remoteCount > 0
            ? `تم رفع ${stored.length} صورة بانر على الخادم لتظهر لكل المستخدمين ✓`
            : `⚠️ تم حفظ ${stored.length} صورة محليًا على هذا الجهاز فقط — ${lastError || "تأكد من الاتصال بالخادم."}`,
        );
      } else {
        setMediaUploadNote("");
        Alert.alert("تنبيه", lastError || "تعذّر رفع الصورة (الحد الأقصى 20 ميجابايت).");
      }
    } catch {
      setMediaUploadNote("");
      Alert.alert("تنبيه", "تعذّر قراءة الصورة المختارة من الجهاز.");
    } finally {
      setUploadingMedia(false);
    }
  };

  const pickFlashMediaFromPhone = async () => {
    if (uploadingMedia) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: "video/*",
        multiple: false,
        copyToCacheDirectory: false,
        base64: false,
      });
      if (res.canceled || !Array.isArray(res.assets) || !res.assets[0]?.uri) return;
      const asset = res.assets[0];
      if (typeof asset.size === "number" && asset.size > 20 * 1024 * 1024) {
        const mb = (asset.size / (1024 * 1024)).toFixed(1);
        Alert.alert("الفيديو أكبر من الحد المسموح", `حجم الفيديو ${mb} ميجابايت — الحد الأقصى 20 ميجابايت.`);
        return;
      }
      setUploadingMedia(true);
      setMediaUploadNote("جارٍ رفع الفيديو…");
      const uploaded = await uploadAdMediaFile(asset.uri, asset.name, asset.size, asset.mimeType);
      if (uploaded.url) {
        setAdFlashMediaUrl(uploaded.url);
        setMediaUploadNote(
          uploaded.uploadedRemote
            ? "تم رفع ملف الفلاش / الفيديو على الخادم لتظهر لكل المستخدمين ✓"
            : `⚠️ تم حفظ الملف محليًا فقط — ${uploaded.error || "تأكد من الاتصال بالخادم."}`,
        );
      } else {
        setMediaUploadNote("");
        Alert.alert("تنبيه", uploaded.error || "تعذّر رفع الفيديو (الحد الأقصى 20 ميجابايت).");
      }
    } catch {
      setMediaUploadNote("");
      Alert.alert("تنبيه", "تعذّر قراءة ملف الفلاش أو الفيديو من الجهاز.");
    } finally {
      setUploadingMedia(false);
    }
  };

  const saveAdModal = async () => {
    const title = adTitle.trim();
    if (!title) {
      Alert.alert("تنبيه", "أدخل عنوان الإعلان أولًا.");
      return;
    }
    const pendingBanner = adBannerDraftUrl.trim();
    const combinedBanners = pendingBanner && /^https?:\/\//i.test(pendingBanner)
      ? Array.from(new Set([...adBanners, pendingBanner])).slice(0, 10)
      : adBanners;

    const resolvedDays = adPermanent
      ? null
      : adUseCustomDays
        ? clampDurationDays(adCustomDays, adDurationDays)
        : adDurationDays;
    const nowMs = Date.now();
    const startsAt = resolvedDays ? new Date(nowMs).toISOString() : undefined;
    const expiresAt = resolvedDays ? computeExpiresAtIso(resolvedDays, nowMs) : undefined;

    if (approvingSubId) {
      setSaving(true);
      setAdModalOpen(false);
      try {
        const res = await approveAdSubmission(approvingSubId, {
          adType,
          title,
          subtitle: adSubtitle.trim(),
          fullDescription: adFullDescription.trim(),
          advertiserName: adAdvertiserName.trim(),
          promoCode: adPromoCode.trim(),
          contactPhone: adContactPhone.trim(),
          ctaText: adCta.trim() || "عرض الإعلان",
          targetUrl: adTargetUrl.trim(),
          banners: combinedBanners,
          flashMediaUrl: adFlashMediaUrl.trim(),
          flashStyle: adFlashStyle,
          openMode: adOpenMode,
          badgeText: adBadge.trim() || adContentTypeLabel(adType),
          accentColor: adAccent,
          placement: adPlacement,
          permanent: adPermanent,
          durationDays: resolvedDays ?? undefined,
        });
        if (res.ok) {
          setPendingSubmissions((prev) => prev.filter((item) => item.id !== approvingSubId));
          setApprovingSubId(null);
          setStatusIsWarning(false);
          setStatusMsg(
            `تمت الموافقة ونشر الإعلان (${adPermanent ? "دائم" : formatDurationDaysLabel(resolvedDays)}) ✓`,
          );
        } else {
          setStatusIsWarning(true);
          setStatusMsg(res.error || "تعذّر الموافقة على الإعلان.");
        }
      } finally {
        setSaving(false);
      }
      return;
    }

    const existing = draft.ads.find((a) => a.id === editingAdId);
    const nextAd: AdBannerItem = {
      id: editingAdId || `ad-${Date.now().toString(36)}`,
      title,
      subtitle: adSubtitle.trim(),
      fullDescription: adFullDescription.trim(),
      advertiserName: adAdvertiserName.trim(),
      promoCode: adPromoCode.trim(),
      contactPhone: adContactPhone.trim(),
      ctaText: adCta.trim() || "عرض الإعلان",
      targetUrl: adTargetUrl.trim(),
      imageUrl: combinedBanners[0] || "",
      banners: combinedBanners,
      flashMediaUrl: adFlashMediaUrl.trim(),
      flashStyle: adFlashStyle,
      openMode: adOpenMode,
      badgeText: adBadge.trim() || "إعلان",
      accentColor: adAccent,
      placement: adPlacement,
      isActive: existing ? existing.isActive : true,
      clicks: existing ? existing.clicks : 0,
      adType,
      durationDays: resolvedDays,
      ...(startsAt ? { startsAt } : {}),
      ...(expiresAt ? { expiresAt } : {}),
    };
    const nextAds = editingAdId
      ? draft.ads.map((a) => (a.id === editingAdId ? nextAd : a))
      : [nextAd, ...draft.ads];
    setAdModalOpen(false);
    await persistConfig({ ...draft, ads: nextAds }, editingAdId ? "تم تعديل الإعلان" : "تمت إضافة الإعلان");
  };

  const toggleAdActive = async (id: string) => {
    const nextAds = draft.ads.map((a) => (a.id === id ? { ...a, isActive: !a.isActive } : a));
    await persistConfig({ ...draft, ads: nextAds }, "تم تحديث حالة الإعلان");
  };

  const deleteAd = (id: string) => {
    Alert.alert("حذف الإعلان", "هل تريد إزالة هذا الإعلان نهائيًا؟", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "حذف",
        style: "destructive",
        onPress: () => {
          const nextAds = draft.ads.filter((a) => a.id !== id);
          void persistConfig({ ...draft, ads: nextAds }, "تم حذف الإعلان");
        },
      },
    ]);
  };

  const openNewItem = () => {
    setEditingItemId(null);
    setItemTitle("");
    setItemSubtitle("");
    setItemUrl("");
    setItemIcon("star-outline");
    setItemModalOpen(true);
  };

  const openEditItem = (item: CustomShortcutItem) => {
    setEditingItemId(item.id);
    setItemTitle(item.title);
    setItemSubtitle(item.subtitle);
    setItemUrl(item.url);
    setItemIcon(item.icon || "star-outline");
    setItemModalOpen(true);
  };

  const saveItemModal = async () => {
    const title = itemTitle.trim();
    if (!title) {
      Alert.alert("تنبيه", "أدخل عنوان العنصر.");
      return;
    }
    const existing = draft.customItems.find((i) => i.id === editingItemId);
    const nextItem: CustomShortcutItem = {
      id: editingItemId || `item-${Date.now().toString(36)}`,
      title,
      subtitle: itemSubtitle.trim(),
      url: itemUrl.trim(),
      icon: itemIcon,
      isActive: existing ? existing.isActive : true,
    };
    const nextItems = editingItemId
      ? draft.customItems.map((i) => (i.id === editingItemId ? nextItem : i))
      : [nextItem, ...draft.customItems];
    setItemModalOpen(false);
    await persistConfig({ ...draft, customItems: nextItems }, editingItemId ? "تم تعديل العنصر" : "تمت إضافة العنصر");
  };

  const toggleItemActive = async (id: string) => {
    const nextItems = draft.customItems.map((i) => (i.id === id ? { ...i, isActive: !i.isActive } : i));
    await persistConfig({ ...draft, customItems: nextItems }, "تم تحديث حالة العنصر");
  };

  const deleteItem = (id: string) => {
    const nextItems = draft.customItems.filter((i) => i.id !== id);
    void persistConfig({ ...draft, customItems: nextItems }, "تمت إزالة العنصر");
  };

  const handleSavePin = async () => {
    const res = await changeAdminPin(currentPin, newPin);
    if (!res.ok) {
      Alert.alert("خطأ", res.error || "تعذّر تغيير الرمز.");
      return;
    }
    setCurrentPin("");
    setNewPin("");
    setStatusMsg(res.syncedRemote ? "تم تغيير رمز المسؤول وحفظه على الخادم ✓" : "تم تغيير رمز المسؤول محليًا ✓");
  };

  const handleResetAll = () => {
    Alert.alert("استعادة الافتراضي", "سيتم استعادة الإعلانات والنصوص والإعدادات الافتراضية للواجهة.", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "استعادة",
        style: "destructive",
        onPress: () => {
          void resetAdminControlConfig().then((res) => {
            setDraft(res.config);
            setStatusMsg("تمت استعادة الإعدادات الافتراضية ✓");
          });
        },
      },
    ]);
  };

  return (
    <SafeAreaView edges={["top", "left", "right", "bottom"]} style={{ flex: 1, backgroundColor: C.paper }}>
      {/* Top Bar */}
      <View style={s.topBar}>
        <Pressable onPress={goBackSafely} style={s.backBtn}>
          <MaterialCommunityIcons name="arrow-right" size={20} color={C.ink} />
          <Text style={s.backText}>رجوع للتطبيق</Text>
        </Pressable>
        <View style={s.topTitleBox}>
          <Text style={s.topTitle}>لوحة تحكم المسؤول</Text>
          <Text style={s.topSub}>إدارة كاملة للإعلانات والواجهة والمنصات</Text>
        </View>
        <Pressable
          onPress={() => void handleManualOtaCheck()}
          disabled={checkingOta}
          style={[s.otaTopBtn, checkingOta && { opacity: 0.65 }]}
        >
          <MaterialCommunityIcons name="cloud-sync-outline" size={16} color={C.white} />
          <Text style={s.otaTopBtnText}>{checkingOta ? "تحديث..." : "تحديث"}</Text>
        </Pressable>
      </View>

      {/* Admin Navigation Tabs */}
      <View style={s.tabsRow}>
        {[
          { key: "requests", label: pendingSubmissions.length > 0 ? `طلبات (${pendingSubmissions.length})` : "الطلبات", icon: "clipboard-check-outline" },
          { key: "ads", label: "الإعلانات", icon: "bullhorn-outline" },
          { key: "items", label: "الإضافات", icon: "view-grid-plus-outline" },
          { key: "app", label: "البرنامج", icon: "tune-variant" },
          { key: "security", label: "الأمان", icon: "shield-key-outline" },
        ].map((item) => {
          const active = tab === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => {
                setTab(item.key as AdminTab);
                if (item.key === "requests") void refreshSubmissions();
              }}
              style={[s.tabBtn, active && s.tabBtnActive]}
            >
              <MaterialCommunityIcons name={item.icon as never} size={15} color={active ? C.white : C.greenDark} />
              <Text style={[s.tabText, active && s.tabTextActive]} numberOfLines={1}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {syncStatus !== "unknown" && (
        <View style={[s.syncBanner, syncStatus === "online" ? s.syncBannerOnline : s.syncBannerOffline]}>
          <MaterialCommunityIcons
            name={syncStatus === "online" ? "cloud-check-outline" : "cloud-off-outline"}
            size={15}
            color={syncStatus === "online" ? C.greenDark : "#92400E"}
          />
          <Text style={[s.syncBannerText, syncStatus === "online" ? s.syncTextOnline : s.syncTextOffline]}>
            {syncStatus === "online"
              ? "متصل بالسيرفر المباشر — أي إعلان توافق عليه أو تضيفه يظهر فورًا"
              : "غير متصل بسيرفر النشر — تحقق من الإنترنت ثم اضغط فحص"}
          </Text>
          <Pressable
            onPress={() => {
              void fetchRemoteAppControlConfig();
              void refreshSubmissions();
            }}
            hitSlop={6}
            style={s.retrySyncBtn}
          >
            <Text style={s.retrySyncText}>تحديث</Text>
          </Pressable>
        </View>
      )}

      {!!statusMsg && (
        <View style={[s.statusPill, statusIsWarning && s.statusPillWarning]}>
          <MaterialCommunityIcons
            name={statusIsWarning ? "alert-circle-outline" : "check-circle"}
            size={16}
            color={statusIsWarning ? "#92400E" : C.greenDark}
          />
          <Text style={[s.statusPillText, statusIsWarning && s.statusPillTextWarning]}>{statusMsg}</Text>
        </View>
      )}

      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {tab === "requests" && (
          <>
            <View style={s.card}>
              <View style={s.rowBetween}>
                <Pressable onPress={() => void refreshSubmissions()} style={s.retrySyncBtn}>
                  <Text style={s.retrySyncText}>{loadingSubmissions ? "جارٍ التحديث…" : "تحديث الطلبات"}</Text>
                </Pressable>
                <Text style={s.cardTitle}>طلبات الإعلانات بانتظار موافقتك ({pendingSubmissions.length})</Text>
              </View>
              <Text style={s.mutedNote}>
                لا يظهر أي إعلان يرسله المستخدم للعامة إلا بعد أن تضغط «موافقة ونشر» وتحدد مدة الظهور.
              </Text>
            </View>

            {pendingSubmissions.length === 0 ? (
              <View style={s.card}>
                <Text style={s.mutedNote}>
                  {loadingSubmissions ? "جارٍ جلب الطلبات من السيرفر…" : "لا توجد طلبات إعلانات معلّقة حاليًا."}
                </Text>
              </View>
            ) : (
              pendingSubmissions.map((sub) => {
                const previewImg = sub.banners?.[0] || "";
                const waDigits = sub.contactPhone ? normalizeWhatsAppDigits(sub.contactPhone) : "";
                return (
                  <View key={sub.id} style={s.itemCard}>
                    <View style={s.rowBetween}>
                      <View style={[s.colorDot, { backgroundColor: sub.accentColor }]} />
                      <Text style={s.itemTitle} numberOfLines={1}>{sub.title}</Text>
                      <Text style={s.metaChip}>{adContentTypeLabel(sub.adType)}</Text>
                    </View>
                    {!!previewImg && (
                      <Image source={{ uri: previewImg }} style={{ width: "100%", height: 110, borderRadius: 10 }} contentFit="cover" />
                    )}
                    {!!sub.subtitle && <Text style={s.itemSub}>{sub.subtitle}</Text>}
                    {!!sub.fullDescription && <Text style={s.mutedNote} numberOfLines={3}>{sub.fullDescription}</Text>}
                    <View style={s.metaRow}>
                      <Text style={s.metaChip}>رقم: {sub.id}</Text>
                      <Text style={s.metaChip}>المدة المطلوبة: {formatDurationDaysLabel(sub.requestedDays)}</Text>
                      {!!sub.advertiserName && <Text style={s.metaChip}>المعلن: {sub.advertiserName}</Text>}
                      {!!sub.flashMediaUrl && <Text style={s.metaChip}>فيديو مرفق ✓</Text>}
                    </View>
                    <View style={s.actionRow}>
                      <Pressable
                        disabled={saving}
                        onPress={() => quickApproveSubmission(sub, sub.requestedDays)}
                        style={[s.editBtn, { backgroundColor: C.green }]}
                      >
                        <MaterialCommunityIcons name="check-bold" size={14} color={C.white} />
                        <Text style={[s.editBtnText, { color: C.white }]}>موافقة ونشر</Text>
                      </Pressable>
                      <Pressable onPress={() => openReviewSubmission(sub)} style={s.editBtn}>
                        <MaterialCommunityIcons name="pencil-outline" size={14} color={C.greenDark} />
                        <Text style={s.editBtnText}>تعديل ومدة</Text>
                      </Pressable>
                      {!!waDigits && (
                        <Pressable
                          onPress={() => {
                            const msg = encodeURIComponent(`مرحبًا بخصوص طلب إعلانك رقم ${sub.id}: ${sub.title}`);
                            void Linking.openURL(`https://wa.me/${waDigits}?text=${msg}`).catch(() => undefined);
                          }}
                          style={s.previewBtn}
                        >
                          <MaterialCommunityIcons name="whatsapp" size={15} color="#16A34A" />
                        </Pressable>
                      )}
                      <Pressable onPress={() => rejectSubmission(sub.id)} style={s.delBtn}>
                        <MaterialCommunityIcons name="trash-can-outline" size={15} color={C.danger} />
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </>
        )}

        {tab === "ads" && (
          <>
            <View style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.cardTitle}>معاينة البانر العلوي المباشر</Text>
                <Switch
                  value={draft.showAdsBanner}
                  onValueChange={(v) => void persistConfig({ ...draft, showAdsBanner: v }, "تم تحديث ظهور البانر")}
                  trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                  thumbColor={draft.showAdsBanner ? C.green : "#F4F6F5"}
                />
              </View>
              {draft.showAdsBanner ? (
                <AdBanner ads={draft.ads} placement="top" />
              ) : (
                <Text style={s.mutedNote}>البانر الإعلاني متوقف حاليًا ولا يظهر للمستخدمين.</Text>
              )}
            </View>

            <Pressable onPress={openNewAd} style={s.addBtn}>
              <MaterialCommunityIcons name="plus-circle-outline" size={20} color={C.white} />
              <Text style={s.addBtnText}>إضافة إعلان أو بانر جديد</Text>
            </Pressable>

            {draft.ads.map((ad) => {
              const expiryLabel = remainingAdTimeLabel(ad.expiresAt);
              const isExpired = expiryLabel === "منتهي الصلاحية";
              return (
                <View key={ad.id} style={s.itemCard}>
                  <View style={s.rowBetween}>
                    <View style={[s.colorDot, { backgroundColor: ad.accentColor }]} />
                    <Text style={s.itemTitle} numberOfLines={1}>{ad.title}</Text>
                    <Switch
                      value={ad.isActive}
                      onValueChange={() => void toggleAdActive(ad.id)}
                      trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                      thumbColor={ad.isActive ? C.green : "#F4F6F5"}
                    />
                  </View>
                  {!!ad.subtitle && <Text style={s.itemSub}>{ad.subtitle}</Text>}
                  <View style={s.metaRow}>
                    <Text style={s.metaChip}>{ad.placement === "top" ? "أعلى الواجهة" : "أسفل الواجهة"}</Text>
                    <Text style={[s.metaChip, isExpired && { backgroundColor: C.dangerBg, color: C.danger }]}>{expiryLabel}</Text>
                    <Text style={s.metaChip}>{ad.clicks} نقرة</Text>
                    {!!ad.adType && <Text style={s.metaChip}>{adContentTypeLabel(ad.adType)}</Text>}
                    {!!ad.banners?.length && <Text style={s.metaChip}>{ad.banners.length} بانر</Text>}
                    {!!ad.flashMediaUrl && <Text style={s.metaChip}>فلاش/فيديو ✓</Text>}
                  </View>
                  <View style={s.actionRow}>
                    <Pressable
                      onPress={() => router.push({ pathname: "/ad-view", params: { id: ad.id } } as never)}
                      style={s.previewBtn}
                    >
                      <MaterialCommunityIcons name="eye-outline" size={15} color={C.ink} />
                      <Text style={s.previewBtnText}>معاينة</Text>
                    </Pressable>
                    <Pressable onPress={() => openEditAd(ad)} style={s.editBtn}>
                      <MaterialCommunityIcons name="pencil-outline" size={15} color={C.greenDark} />
                      <Text style={s.editBtnText}>تعديل / مدة</Text>
                    </Pressable>
                    <Pressable onPress={() => deleteAd(ad.id)} style={s.delBtn}>
                      <MaterialCommunityIcons name="trash-can-outline" size={15} color={C.danger} />
                      <Text style={s.delBtnText}>إزالة</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </>
        )}

        {tab === "items" && (
          <>
            <View style={s.card}>
              <Text style={s.cardTitle}>أزرار وروابط مخصصة داخل الواجهة</Text>
              <Text style={s.mutedNote}>أضف أي روابط أو خدمات (تليجرام، واتساب دعم، عروض خاصة، شروحات) أو عدّلها أو احذفها في أي وقت.</Text>
            </View>

            <Pressable onPress={openNewItem} style={s.addBtn}>
              <MaterialCommunityIcons name="plus-circle-outline" size={20} color={C.white} />
              <Text style={s.addBtnText}>إضافة زر / رابط مخصص</Text>
            </Pressable>

            {draft.customItems.length === 0 ? (
              <View style={s.card}>
                <Text style={s.mutedNote}>لا توجد إضافات مخصصة بعد. اضغط «إضافة زر / رابط مخصص» للبدء.</Text>
              </View>
            ) : (
              draft.customItems.map((item) => (
                <View key={item.id} style={s.itemCard}>
                  <View style={s.rowBetween}>
                    <MaterialCommunityIcons name={(item.icon || "star-outline") as never} size={18} color={C.greenDark} />
                    <Text style={s.itemTitle} numberOfLines={1}>{item.title}</Text>
                    <Switch
                      value={item.isActive}
                      onValueChange={() => void toggleItemActive(item.id)}
                      trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                      thumbColor={item.isActive ? C.green : "#F4F6F5"}
                    />
                  </View>
                  {!!item.subtitle && <Text style={s.itemSub}>{item.subtitle}</Text>}
                  {!!item.url && <Text style={s.urlPreview} numberOfLines={1}>{item.url}</Text>}
                  <View style={s.actionRow}>
                    <Pressable onPress={() => openEditItem(item)} style={s.editBtn}>
                      <MaterialCommunityIcons name="pencil-outline" size={15} color={C.greenDark} />
                      <Text style={s.editBtnText}>تعديل</Text>
                    </Pressable>
                    <Pressable onPress={() => deleteItem(item.id)} style={s.delBtn}>
                      <MaterialCommunityIcons name="trash-can-outline" size={15} color={C.danger} />
                      <Text style={s.delBtnText}>إزالة</Text>
                    </Pressable>
                  </View>
                </View>
              ))
            )}
          </>
        )}

        {tab === "app" && (
          <>
            <View style={s.card}>
              <Text style={s.cardTitle}>نصوص الواجهة الرئيسية</Text>
              <Text style={s.label}>اسم التطبيق</Text>
              <TextInput value={draft.brandName} onChangeText={(v) => setDraft({ ...draft, brandName: v })} style={s.input} textAlign="right" />
              <Text style={s.label}>الوصف المختصر</Text>
              <TextInput value={draft.brandCaption} onChangeText={(v) => setDraft({ ...draft, brandCaption: v })} style={s.input} textAlign="right" />
              <Text style={s.label}>العنوان الرئيسي بالواجهة</Text>
              <TextInput value={draft.heroTitle} onChangeText={(v) => setDraft({ ...draft, heroTitle: v })} style={s.input} textAlign="right" />
              <Text style={s.label}>النص الفرعي بالواجهة</Text>
              <TextInput value={draft.heroBadge} onChangeText={(v) => setDraft({ ...draft, heroBadge: v })} style={s.input} textAlign="right" />
            </View>

            <View style={s.card}>
              <Text style={s.cardTitle}>التحكم في الأقسام والتنبيهات</Text>
              <View style={s.toggleRow}>
                <Text style={s.toggleLabel}>إظهار البانر الإعلاني</Text>
                <Switch value={draft.showAdsBanner} onValueChange={(v) => setDraft({ ...draft, showAdsBanner: v })} trackColor={{ false: "#D2DDD7", true: "#86D2BE" }} thumbColor={draft.showAdsBanner ? C.green : "#F4F6F5"} />
              </View>
              <View style={s.toggleRow}>
                <Text style={s.toggleLabel}>إظهار قسم تصاريح المنصات</Text>
                <Switch value={draft.showPlatformsAuth} onValueChange={(v) => setDraft({ ...draft, showPlatformsAuth: v })} trackColor={{ false: "#D2DDD7", true: "#86D2BE" }} thumbColor={draft.showPlatformsAuth ? C.green : "#F4F6F5"} />
              </View>
              <View style={s.toggleRow}>
                <Text style={s.toggleLabel}>إظهار أزرار الاستيراد والتحديث</Text>
                <Switch value={draft.showUtilityRow} onValueChange={(v) => setDraft({ ...draft, showUtilityRow: v })} trackColor={{ false: "#D2DDD7", true: "#86D2BE" }} thumbColor={draft.showUtilityRow ? C.green : "#F4F6F5"} />
              </View>
              <View style={s.toggleRow}>
                <Text style={s.toggleLabel}>شريط تنبيه علوي</Text>
                <Switch value={draft.noticeEnabled} onValueChange={(v) => setDraft({ ...draft, noticeEnabled: v })} trackColor={{ false: "#D2DDD7", true: "#86D2BE" }} thumbColor={draft.noticeEnabled ? C.green : "#F4F6F5"} />
              </View>
              {draft.noticeEnabled && (
                <TextInput
                  value={draft.noticeText}
                  onChangeText={(v) => setDraft({ ...draft, noticeText: v })}
                  placeholder="اكتب نص التنبيه أو العرض..."
                  style={s.input}
                  textAlign="right"
                />
              )}
              <View style={s.toggleRow}>
                <Text style={s.toggleLabel}>وضع الصيانة المؤقت</Text>
                <Switch value={draft.maintenanceMode} onValueChange={(v) => setDraft({ ...draft, maintenanceMode: v })} trackColor={{ false: "#D2DDD7", true: "#F59E0B" }} thumbColor={draft.maintenanceMode ? "#B45309" : "#F4F6F5"} />
              </View>
              {draft.maintenanceMode && (
                <TextInput
                  value={draft.maintenanceMessage}
                  onChangeText={(v) => setDraft({ ...draft, maintenanceMessage: v })}
                  placeholder="رسالة الصيانة للمستخدمين..."
                  style={s.input}
                  textAlign="right"
                />
              )}
            </View>

            <View style={s.card}>
              <Text style={s.cardTitle}>تفعيل / تعطيل المنصات</Text>
              {PLATFORM_KEYS.map((key) => (
                <View key={key} style={s.toggleRow}>
                  <Text style={s.toggleLabel}>{key}</Text>
                  <Switch
                    value={draft.enabledPlatforms[key]}
                    onValueChange={(v) =>
                      setDraft({
                        ...draft,
                        enabledPlatforms: { ...draft.enabledPlatforms, [key]: v },
                      })
                    }
                    trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                    thumbColor={draft.enabledPlatforms[key] ? C.green : "#F4F6F5"}
                  />
                </View>
              ))}
            </View>

            <Pressable disabled={saving} onPress={() => void persistConfig(draft, "تم حفظ إعدادات البرنامج")} style={s.addBtn}>
              <MaterialCommunityIcons name="content-save-check-outline" size={20} color={C.white} />
              <Text style={s.addBtnText}>{saving ? "جارٍ الحفظ…" : "حفظ ونشر كل التعديلات"}</Text>
            </Pressable>
          </>
        )}

        {tab === "security" && (
          <>
            <View style={s.card}>
              <Text style={s.cardTitle}>تغيير رمز دخول المسؤول</Text>
              <Text style={s.mutedNote}>الرمز الافتراضي عند أول تشغيل هو: 203040. غيّره لرمز سري خاص بك قبل النشر.</Text>
              <Text style={s.label}>الرمز الحالي</Text>
              <TextInput value={currentPin} onChangeText={setCurrentPin} secureTextEntry style={s.input} textAlign="right" />
              <Text style={s.label}>الرمز الجديد (4 خانات فأكثر)</Text>
              <TextInput value={newPin} onChangeText={setNewPin} secureTextEntry style={s.input} textAlign="right" />
              <Pressable onPress={() => void handleSavePin()} style={s.addBtn}>
                <MaterialCommunityIcons name="lock-reset" size={19} color={C.white} />
                <Text style={s.addBtnText}>تحديث رمز الدخول</Text>
              </Pressable>
            </View>

            <View style={s.card}>
              <Text style={s.cardTitle}>إدارة الحالة</Text>
              <Pressable onPress={handleResetAll} style={s.delBtnFull}>
                <MaterialCommunityIcons name="restore" size={18} color={C.danger} />
                <Text style={s.delBtnText}>استعادة الإعدادات والإعلانات الافتراضية</Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>

      {/* Ad Banner Editor Modal */}
      <Modal visible={adModalOpen} transparent animationType="slide" onRequestClose={() => setAdModalOpen(false)}>
        <View style={s.modalBackdrop}>
          <ScrollView contentContainerStyle={s.modalScroll} keyboardShouldPersistTaps="handled">
            <View style={s.modalCard}>
              <Text style={s.modalTitle}>
                {approvingSubId
                  ? "مراجعة وتعديل والموافقة على طلب الإعلان"
                  : editingAdId
                    ? "تعديل الإعلان والمدة والصفحة الخلفية"
                    : "إضافة إعلان متجر / مؤسسة"}
              </Text>
              <Pressable onPress={applyStorePreset} style={s.pickMediaBtn}>
                <MaterialCommunityIcons name="storefront-outline" size={16} color={C.greenDark} />
                <Text style={s.pickMediaBtnText}>تعبئة قالب جاهز لمتجر أو مؤسسة</Text>
              </Pressable>

              <Text style={s.sectionHeaderLabel}>1. نوع الإعلان ومدة الظهور للمستخدمين</Text>
              <Text style={s.label}>نوع الإعلان</Text>
              <View style={s.chipRow}>
                {AD_CONTENT_TYPES.map((ct) => (
                  <Pressable
                    key={ct.value}
                    onPress={() => setAdType(ct.value)}
                    style={[s.choiceChip, adType === ct.value && s.choiceChipActive]}
                  >
                    <Text style={[s.choiceText, adType === ct.value && s.choiceTextActive]}>{ct.label}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={s.label}>مدة النشر (يختفي تلقائيًا عند انتهائها)</Text>
              <View style={s.chipRow}>
                <Pressable
                  onPress={() => {
                    setAdPermanent(true);
                    setAdUseCustomDays(false);
                  }}
                  style={[s.choiceChip, adPermanent && s.choiceChipActive]}
                >
                  <Text style={[s.choiceText, adPermanent && s.choiceTextActive]}>دائم</Text>
                </Pressable>
                {AD_DURATION_PRESETS.map((preset) => {
                  const active = !adPermanent && !adUseCustomDays && adDurationDays === preset.days;
                  return (
                    <Pressable
                      key={preset.days}
                      onPress={() => {
                        setAdPermanent(false);
                        setAdUseCustomDays(false);
                        setAdDurationDays(preset.days);
                      }}
                      style={[s.choiceChip, active && s.choiceChipActive]}
                    >
                      <Text style={[s.choiceText, active && s.choiceTextActive]}>{preset.label}</Text>
                    </Pressable>
                  );
                })}
                <Pressable
                  onPress={() => {
                    setAdPermanent(false);
                    setAdUseCustomDays(true);
                  }}
                  style={[s.choiceChip, !adPermanent && adUseCustomDays && s.choiceChipActive]}
                >
                  <Text style={[s.choiceText, !adPermanent && adUseCustomDays && s.choiceTextActive]}>عدد أيام</Text>
                </Pressable>
              </View>
              {!adPermanent && adUseCustomDays && (
                <TextInput
                  value={adCustomDays}
                  onChangeText={setAdCustomDays}
                  placeholder="أدخل عدد الأيام (1 إلى 365)"
                  keyboardType="number-pad"
                  style={s.input}
                  textAlign="right"
                />
              )}
              <Text style={s.urlPreview}>
                المدة المختارة: {adPermanent ? "دائم بدون انتهاء" : formatDurationDaysLabel(adUseCustomDays ? clampDurationDays(adCustomDays, adDurationDays) : adDurationDays)}
              </Text>

              <Text style={s.sectionHeaderLabel}>2. بيانات الشريط الإعلاني بالواجهة</Text>
              <Text style={s.label}>عنوان الإعلان *</Text>
              <TextInput value={adTitle} onChangeText={setAdTitle} placeholder="مثال: خصم 50% على..." style={s.input} textAlign="right" />
              <Text style={s.label}>الوصف القصير</Text>
              <TextInput value={adSubtitle} onChangeText={setAdSubtitle} placeholder="سطر تعريفي سريع..." style={s.input} textAlign="right" />
              <Text style={s.label}>الشارة</Text>
              <TextInput value={adBadge} onChangeText={setAdBadge} placeholder="إعلان" style={s.input} textAlign="right" />
              <Text style={s.label}>نص الزر</Text>
              <TextInput value={adCta} onChangeText={setAdCta} placeholder="عرض الإعلان / اشترك الآن" style={s.input} textAlign="right" />

              <Text style={s.label}>تأثير الفلاش والحركة</Text>
              <View style={s.chipRow}>
                {AD_FLASH_STYLES.map((st) => (
                  <Pressable
                    key={st.value}
                    onPress={() => setAdFlashStyle(st.value)}
                    style={[s.choiceChip, adFlashStyle === st.value && s.choiceChipActive]}
                  >
                    <Text style={[s.choiceText, adFlashStyle === st.value && s.choiceTextActive]}>{st.label}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={s.label}>الموقع</Text>
              <View style={s.chipRow}>
                {[
                  { id: "top", label: "أعلى الواجهة" },
                  { id: "bottom", label: "أسفل الواجهة" },
                ].map((pos) => (
                  <Pressable
                    key={pos.id}
                    onPress={() => setAdPlacement(pos.id as "top" | "bottom")}
                    style={[s.choiceChip, adPlacement === pos.id && s.choiceChipActive]}
                  >
                    <Text style={[s.choiceText, adPlacement === pos.id && s.choiceTextActive]}>{pos.label}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={s.label}>لون الإعلان</Text>
              <View style={s.chipRow}>
                {AD_ACCENT_COLORS.map((col) => (
                  <Pressable
                    key={col.value}
                    onPress={() => setAdAccent(col.value)}
                    style={[
                      s.colorPick,
                      { backgroundColor: col.value },
                      adAccent === col.value && s.colorPickActive,
                    ]}
                  />
                ))}
              </View>

              <View style={s.sectionDivider} />
              <Text style={s.sectionHeaderLabel}>2. الصفحة الخلفية للإعلان (البنرات والفلاش)</Text>

              <Text style={s.label}>سلوك الضغط على الإعلان</Text>
              <View style={s.chipRow}>
                {[
                  { id: "landing", label: "فتح الصفحة الخلفية للإعلان" },
                  { id: "direct", label: "فتح الرابط مباشرة" },
                ].map((mode) => (
                  <Pressable
                    key={mode.id}
                    onPress={() => setAdOpenMode(mode.id as AdOpenMode)}
                    style={[s.choiceChip, adOpenMode === mode.id && s.choiceChipActive]}
                  >
                    <Text style={[s.choiceText, adOpenMode === mode.id && s.choiceTextActive]}>{mode.label}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={s.label}>النص الكامل للإعلان (يظهر بالصفحة الخلفية)</Text>
              <TextInput
                value={adFullDescription}
                onChangeText={setAdFullDescription}
                placeholder="اكتب كل تفاصيل الإعلان والعروض والمميزات هنا..."
                multiline
                numberOfLines={4}
                style={[s.input, s.multilineInput]}
                textAlign="right"
                textAlignVertical="top"
              />

              <Text style={s.label}>صور / بنرات الدعاية للمتاجر والمؤسسات ({adBanners.length})</Text>
              <Pressable disabled={uploadingMedia} onPress={() => void pickBannerImagesFromPhone()} style={s.pickMediaBtn}>
                <MaterialCommunityIcons name="image-multiple-outline" size={16} color={C.greenDark} />
                <Text style={s.pickMediaBtnText}>
                  {uploadingMedia ? "جارٍ رفع البانر…" : "رفع صورة / بنر من الجهاز"}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const url = `${getControlApiBaseUrl()}/admin`;
                  void WebBrowser.openBrowserAsync(url, {
                    toolbarColor: "#0F5C4E",
                    controlsColor: "#FFFFFF",
                    showTitle: true,
                  }).catch(() => void Linking.openURL(url).catch(() => undefined));
                }}
                style={[s.pickMediaBtn, { backgroundColor: "#E0F2FE", borderColor: "#7DD3FC" }]}
              >
                <MaterialCommunityIcons name="open-in-new" size={16} color="#0369A1" />
                <Text style={[s.pickMediaBtnText, { color: "#0369A1" }]}>
                  رفع البنر / الفيديو عبر المتصفح (مضمون بدون إغلاق)
                </Text>
              </Pressable>
              {!!mediaUploadNote && <Text style={s.urlPreview}>{mediaUploadNote}</Text>}
              <View style={s.inlineInputRow}>
                <Pressable onPress={addBannerUrlToDraft} style={s.inlineAddBtn}>
                  <Text style={s.inlineAddBtnText}>+ إضافة</Text>
                </Pressable>
                <TextInput
                  value={adBannerDraftUrl}
                  onChangeText={setAdBannerDraftUrl}
                  placeholder="أو الصق رابط بانر https://..."
                  autoCapitalize="none"
                  style={[s.input, { flex: 1 }]}
                  textAlign="left"
                />
              </View>

              {adBanners.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.bannerThumbsRow}>
                  {adBanners.map((uri, idx) => (
                    <View key={`${uri}-${idx}`} style={s.bannerThumbBox}>
                      <Image source={{ uri }} style={s.bannerThumb} contentFit="cover" />
                      <Pressable
                        onPress={() => setAdBanners((prev) => prev.filter((_, i) => i !== idx))}
                        style={s.bannerThumbDel}
                      >
                        <MaterialCommunityIcons name="close" size={12} color={C.white} />
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
              )}

              <Text style={s.label}>فلاش / فيديو دعائي أو GIF (اختياري)</Text>
              <TextInput
                value={adFlashMediaUrl}
                onChangeText={setAdFlashMediaUrl}
                placeholder="https://.../promo.mp4 أو .gif"
                autoCapitalize="none"
                style={s.input}
                textAlign="left"
              />
              <View style={s.inlineInputRow}>
                <Pressable disabled={uploadingMedia} onPress={() => void pickFlashMediaFromPhone()} style={[s.pickMediaBtn, { flex: 1 }]}>
                  <MaterialCommunityIcons name="movie-open-play-outline" size={16} color={C.greenDark} />
                  <Text style={s.pickMediaBtnText}>{uploadingMedia ? "جارٍ الرفع…" : "رفع فيديو / GIF من الجهاز"}</Text>
                </Pressable>
                {!!adFlashMediaUrl && (
                  <Pressable onPress={() => setAdFlashMediaUrl("")} style={s.clearMediaBtn}>
                    <Text style={s.delBtnText}>مسح</Text>
                  </Pressable>
                )}
              </View>

              <Text style={s.label}>اسم المعلن / المتجر (اختياري)</Text>
              <TextInput value={adAdvertiserName} onChangeText={setAdAdvertiserName} placeholder="اسم الشركة أو المعلن" style={s.input} textAlign="right" />
              <Text style={s.label}>كود الخصم (اختياري)</Text>
              <TextInput value={adPromoCode} onChangeText={setAdPromoCode} placeholder="مثال: AWWAD20" style={s.input} textAlign="left" />
              <Text style={s.label}>رقم واتساب / اتصال للتواصل (اختياري)</Text>
              <TextInput value={adContactPhone} onChangeText={setAdContactPhone} placeholder="+9665..." keyboardType="phone-pad" style={s.input} textAlign="left" />
              <Text style={s.label}>رابط الموقع أو العرض (https://...)</Text>
              <TextInput value={adTargetUrl} onChangeText={setAdTargetUrl} placeholder="https://..." autoCapitalize="none" style={s.input} textAlign="left" />

              <View style={s.modalActions}>
                <Pressable onPress={() => setAdModalOpen(false)} style={s.cancelModalBtn}>
                  <Text style={s.cancelModalText}>إلغاء</Text>
                </Pressable>
                <Pressable onPress={() => void saveAdModal()} style={s.saveModalBtn}>
                  <Text style={s.saveModalText}>
                    {approvingSubId ? "موافقة ونشر الإعلان" : "حفظ الإعلان"}
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Custom Shortcut Editor Modal */}
      <Modal visible={itemModalOpen} transparent animationType="slide" onRequestClose={() => setItemModalOpen(false)}>
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>{editingItemId ? "تعديل العنصر" : "إضافة زر / رابط مخصص"}</Text>
            <Text style={s.label}>العنوان *</Text>
            <TextInput value={itemTitle} onChangeText={setItemTitle} placeholder="مثال: تواصل للإعلان معنا" style={s.input} textAlign="right" />
            <Text style={s.label}>وصف مختصر</Text>
            <TextInput value={itemSubtitle} onChangeText={setItemSubtitle} placeholder="واتساب أو تليجرام مباشر" style={s.input} textAlign="right" />
            <Text style={s.label}>الرابط (https://...)</Text>
            <TextInput value={itemUrl} onChangeText={setItemUrl} placeholder="https://..." autoCapitalize="none" style={s.input} textAlign="left" />
            <Text style={s.label}>الأيقونة</Text>
            <View style={s.chipRow}>
              {SHORTCUT_ICONS.map((ic) => (
                <Pressable
                  key={ic.value}
                  onPress={() => setItemIcon(ic.value)}
                  style={[s.choiceChip, itemIcon === ic.value && s.choiceChipActive]}
                >
                  <MaterialCommunityIcons name={ic.value as never} size={14} color={itemIcon === ic.value ? C.white : C.greenDark} />
                  <Text style={[s.choiceText, itemIcon === ic.value && s.choiceTextActive]}>{ic.label}</Text>
                </Pressable>
              ))}
            </View>
            <View style={s.modalActions}>
              <Pressable onPress={() => setItemModalOpen(false)} style={s.cancelModalBtn}>
                <Text style={s.cancelModalText}>إلغاء</Text>
              </Pressable>
              <Pressable onPress={() => void saveItemModal()} style={s.saveModalBtn}>
                <Text style={s.saveModalText}>حفظ</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  topBar: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingTop: 8, paddingBottom: 10, backgroundColor: C.white, borderBottomWidth: 1, borderBottomColor: C.line },
  backBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: C.mint, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  backText: { color: C.greenDark, fontSize: 11, fontWeight: "800" },
  otaTopBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: C.greenDark, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  otaTopBtnText: { color: C.white, fontSize: 11, fontWeight: "800" },
  topTitleBox: { flex: 1, paddingHorizontal: 8 },
  topTitle: { color: C.ink, fontSize: 16, fontWeight: "800", textAlign: "right" },
  topSub: { color: C.muted, fontSize: 10, textAlign: "right" },

  tabsRow: { flexDirection: "row-reverse", gap: 6, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: C.white, borderBottomWidth: 1, borderBottomColor: C.line },
  tabBtn: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 4, paddingVertical: 7, borderRadius: 11, backgroundColor: "#F2F7F4" },
  tabBtnActive: { backgroundColor: C.green },
  tabText: { color: C.greenDark, fontSize: 11, fontWeight: "800" },
  tabTextActive: { color: C.white },

  syncBanner: { flexDirection: "row-reverse", alignItems: "center", gap: 6, marginHorizontal: 14, marginTop: 8, borderRadius: 11, paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1 },
  syncBannerOnline: { backgroundColor: "#ECFDF5", borderColor: "#A7F3D0" },
  syncBannerOffline: { backgroundColor: "#FEF3C7", borderColor: "#FCD34D" },
  syncBannerText: { flex: 1, fontSize: 10.5, fontWeight: "700", textAlign: "right", lineHeight: 15 },
  syncTextOnline: { color: C.greenDark },
  syncTextOffline: { color: "#92400E" },
  retrySyncBtn: { backgroundColor: "#FFFFFFCC", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  retrySyncText: { color: C.ink, fontSize: 10, fontWeight: "800" },

  statusPill: { flexDirection: "row-reverse", alignItems: "center", gap: 6, marginHorizontal: 14, marginTop: 8, backgroundColor: C.mint, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 7 },
  statusPillWarning: { backgroundColor: "#FEF3C7", borderWidth: 1, borderColor: "#FCD34D" },
  statusPillText: { flex: 1, color: C.greenDark, fontSize: 11, fontWeight: "700", textAlign: "right" },
  statusPillTextWarning: { color: "#92400E" },

  page: { padding: 14, gap: 11, paddingBottom: 28 },
  card: { backgroundColor: C.white, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 13, gap: 8 },
  cardTitle: { color: C.ink, fontSize: 14, fontWeight: "800", textAlign: "right" },
  mutedNote: { color: C.muted, fontSize: 11, lineHeight: 17, textAlign: "right" },

  addBtn: { backgroundColor: C.green, borderRadius: 14, minHeight: 45, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 7 },
  addBtnText: { color: C.white, fontSize: 13, fontWeight: "800" },

  itemCard: { backgroundColor: C.white, borderRadius: 15, borderWidth: 1, borderColor: C.line, padding: 12, gap: 7 },
  rowBetween: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 8 },
  colorDot: { width: 12, height: 12, borderRadius: 6 },
  itemTitle: { flex: 1, color: C.ink, fontSize: 13, fontWeight: "800", textAlign: "right" },
  itemSub: { color: C.muted, fontSize: 11, textAlign: "right" },
  urlPreview: { color: C.greenDark, fontSize: 10, textAlign: "right" },
  metaRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
  metaChip: { backgroundColor: "#EEF4F0", color: C.greenDark, fontSize: 10, fontWeight: "700", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, maxWidth: 210 },

  actionRow: { flexDirection: "row-reverse", gap: 8, marginTop: 2 },
  previewBtn: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: "#EEF3F1", borderRadius: 10, paddingVertical: 8 },
  previewBtnText: { color: C.ink, fontSize: 12, fontWeight: "800" },
  editBtn: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: C.mint, borderRadius: 10, paddingVertical: 8 },
  editBtnText: { color: C.greenDark, fontSize: 12, fontWeight: "800" },
  delBtn: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: C.dangerBg, borderRadius: 10, paddingVertical: 8 },
  delBtnFull: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: C.dangerBg, borderRadius: 12, paddingVertical: 11 },
  delBtnText: { color: C.danger, fontSize: 12, fontWeight: "800" },

  label: { color: C.ink, fontSize: 11, fontWeight: "700", textAlign: "right", marginTop: 2 },
  sectionHeaderLabel: { color: C.greenDark, fontSize: 12, fontWeight: "800", textAlign: "right", marginTop: 4 },
  sectionDivider: { height: 1, backgroundColor: C.line, marginVertical: 8 },
  input: { borderWidth: 1, borderColor: "#CEDAD3", borderRadius: 11, paddingHorizontal: 11, paddingVertical: 8, fontSize: 13, color: C.ink, backgroundColor: "#FAFBFB" },
  multilineInput: { minHeight: 84, paddingTop: 10 },
  inlineInputRow: { flexDirection: "row-reverse", alignItems: "center", gap: 7 },
  inlineAddBtn: { backgroundColor: C.green, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  inlineAddBtnText: { color: C.white, fontSize: 12, fontWeight: "800" },
  pickMediaBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: C.mint, borderRadius: 11, paddingVertical: 9, borderWidth: 1, borderColor: "#BFE0D0" },
  pickMediaBtnText: { color: C.greenDark, fontSize: 12, fontWeight: "800" },
  clearMediaBtn: { backgroundColor: C.dangerBg, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 9, alignItems: "center", justifyContent: "center" },
  bannerThumbsRow: { flexDirection: "row-reverse", gap: 8, paddingVertical: 4 },
  bannerThumbBox: { width: 72, height: 54, borderRadius: 10, overflow: "hidden", borderWidth: 1, borderColor: C.line },
  bannerThumb: { width: "100%", height: "100%" },
  bannerThumbDel: { position: "absolute", top: 3, right: 3, width: 18, height: 18, borderRadius: 9, backgroundColor: "rgba(180,35,24,0.9)", alignItems: "center", justifyContent: "center" },
  toggleRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: C.line },
  toggleLabel: { color: C.ink, fontSize: 12, fontWeight: "700" },

  modalBackdrop: { flex: 1, backgroundColor: "rgba(15,35,30,0.55)", justifyContent: "center", padding: 16 },
  modalScroll: { flexGrow: 1, justifyContent: "center" },
  modalCard: { backgroundColor: C.white, borderRadius: 18, padding: 16, gap: 8 },
  modalTitle: { color: C.ink, fontSize: 16, fontWeight: "800", textAlign: "right", marginBottom: 4 },
  chipRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 7 },
  choiceChip: { flexDirection: "row-reverse", alignItems: "center", gap: 4, borderWidth: 1, borderColor: "#CBE0D3", backgroundColor: "#F3F8F5", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  choiceChipActive: { backgroundColor: C.green, borderColor: C.green },
  choiceText: { color: C.greenDark, fontSize: 11, fontWeight: "700" },
  choiceTextActive: { color: C.white },
  colorPick: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: "transparent" },
  colorPickActive: { borderColor: "#152F35", transform: [{ scale: 1.1 }] },
  modalActions: { flexDirection: "row-reverse", gap: 8, marginTop: 8 },
  saveModalBtn: { flex: 1, backgroundColor: C.green, borderRadius: 12, paddingVertical: 11, alignItems: "center" },
  saveModalText: { color: C.white, fontSize: 13, fontWeight: "800" },
  cancelModalBtn: { flex: 1, backgroundColor: "#EDF2EF", borderRadius: 12, paddingVertical: 11, alignItems: "center" },
  cancelModalText: { color: C.ink, fontSize: 13, fontWeight: "800" },
});
