import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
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
  approveAdminActivation,
  approveAndPublishAdminAd,
  blockAdminActivation,
  createAdminAd,
  deleteAdminActivation,
  deleteAdminAd,
  deleteAdminBroadcast,
  deleteAdSubmission,
  directActivateAdminDevice,
  fetchAdminActivations,
  fetchAdminControlState,
  fetchAdminConversations,
  fetchAdminStats,
  fetchBroadcasts,
  fetchPendingAdSubmissions,
  getCachedAppControlConfig,
  getControlApiBaseUrl,
  getRemoteSyncStatus,
  logoutAdmin,
  markAdminConversationRead,
  replyAdminConversation,
  resetAdminControlConfig,
  saveAdminActivationGate,
  saveAdminControlConfig,
  saveAdminVideoPolicy,
  sendAdminBroadcast,
  subscribeRemoteSyncStatus,
  toggleAdminAdActive,
  updateAdminAd,
  uploadAdMediaFile,
  verifyAdminSessionWithServer,
  type AdminActivationItem,
  type RemoteSyncStatus,
} from "@/lib/app-control";
import { applyAvailableUpdate } from "@/lib/app-update";
import {
  activationStatusLabel,
  AD_ACCENT_COLORS,
  AD_CONTENT_TYPES,
  AD_DURATION_PRESETS,
  AD_FLASH_STYLES,
  adContentTypeLabel,
  allowedPlatformsLabel,
  clampDurationDays,
  DEFAULT_ADVERTISER_WHATSAPP,
  formatDurationDaysLabel,
  maxDevicesLabel,
  normalizeWhatsAppDigits,
  parseBlockedUrlsInput,
  parseKeywordsInput,
  parsePhrasesInput,
  remainingAdTimeLabel,
  shortDeviceCode,
  VIDEO_CATEGORY_CATALOG,
  type ActivationAdminFilter,
  type ActivationAllowedPlatforms,
  type ActivationGateConfig,
  type AdBannerItem,
  type AdContentType,
  type AdFlashStyle,
  type AdOpenMode,
  type AdSubmissionItem,
  type AdminDashboardStats,
  type AppControlConfig,
  type BroadcastMessage,
  type CustomShortcutItem,
  type DeviceConversation,
  type SupportedPlatformKey,
  type VideoCategoryKey,
  type VideoDownloadPolicy,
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
  warnBg: "#FEF3C7",
  warnText: "#92400E",
  danger: "#B42318",
  dangerBg: "#FEECEB",
};

type AdminTab = "ads" | "activations" | "blocklist" | "policy" | "messages" | "requests" | "items" | "app";

const PLATFORM_KEYS: SupportedPlatformKey[] = ["YouTube", "TikTok", "Instagram", "Facebook", "X"];
const SHORTCUT_ICONS = [
  { label: "نجمة", value: "star-outline" },
  { label: "إعلان", value: "bullhorn-outline" },
  { label: "واتساب", value: "whatsapp" },
  { label: "تليجرام", value: "send-outline" },
  { label: "رابط", value: "web" },
] as const;

function formatShortDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return d.toLocaleString("ar-EG", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return d.toISOString().slice(0, 16).replace("T", " ");
  }
}

export default function AdminPanelScreen() {
  const router = useRouter();
  const [authState, setAuthState] = useState<"checking" | "authorized" | "denied">("checking");
  const [adminEmail, setAdminEmail] = useState("");
  const [tab, setTab] = useState<AdminTab>("ads");
  const [draft, setDraft] = useState<AppControlConfig>(getCachedAppControlConfig);
  const [stats, setStats] = useState<AdminDashboardStats>({
    totalDevices: 0,
    activeDevices24h: 0,
    visibleAds: 0,
    pendingAds: 0,
    unreadMessages: 0,
  });
  const [pendingSubmissions, setPendingSubmissions] = useState<AdSubmissionItem[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastMessage[]>([]);
  const [conversations, setConversations] = useState<DeviceConversation[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);

  // Broadcast form
  const [bcTitle, setBcTitle] = useState("");
  const [bcBody, setBcBody] = useState("");
  const [sendingBc, setSendingBc] = useState(false);

  // Video Policy & Custom Blocklist form helpers
  const [vpBlockedText, setVpBlockedText] = useState(() => getCachedAppControlConfig().videoPolicy.blockedKeywords.join("، "));
  const [vpAllowedText, setVpAllowedText] = useState(() => getCachedAppControlConfig().videoPolicy.allowedKeywords.join("، "));
  const [vpMaxDurText, setVpMaxDurText] = useState(() => String(getCachedAppControlConfig().videoPolicy.maxDurationMinutes || 0));
  const [newBlockedUrlInput, setNewBlockedUrlInput] = useState("");
  const [newBlockedWordInput, setNewBlockedWordInput] = useState("");
  const [newBlockedPhraseInput, setNewBlockedPhraseInput] = useState("");
  const [rulesSubTab, setRulesSubTab] = useState<"block" | "allow">("block");
  const [newAllowedUrlInput, setNewAllowedUrlInput] = useState("");
  const [newAllowedWordInput, setNewAllowedWordInput] = useState("");
  const [newAllowedPhraseInput, setNewAllowedPhraseInput] = useState("");
  const [activationRequests, setActivationRequests] = useState<AdminActivationItem[]>([]);
  const [activationPendingCount, setActivationPendingCount] = useState(0);
  const [agWaText, setAgWaText] = useState(() => getCachedAppControlConfig().activationGate.adminWhatsapp);
  const [agMsgText, setAgMsgText] = useState(() => getCachedAppControlConfig().activationGate.message);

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
  const [adPermanent, setAdPermanent] = useState<boolean>(false);
  const [adUseCustomDays, setAdUseCustomDays] = useState<boolean>(false);
  const [adCustomDays, setAdCustomDays] = useState<string>("");
  const [adTitle, setAdTitle] = useState("");
  const [adSubtitle, setAdSubtitle] = useState("");
  const [adFullDescription, setAdFullDescription] = useState("");
  const [adAdvertiserName, setAdAdvertiserName] = useState("");
  const [adPromoCode, setAdPromoCode] = useState("");
  const [adContactPhone, setAdContactPhone] = useState(DEFAULT_ADVERTISER_WHATSAPP);
  const [adCta, setAdCta] = useState("عرض الإعلان");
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

  const goBackSafely = useCallback(() => {
    try {
      if (router.canGoBack()) router.back();
      else router.replace("/(tabs)/community" as never);
    } catch {
      router.replace("/(tabs)/community" as never);
    }
  }, [router]);

  const handleUnauthorized = useCallback(() => {
    setAuthState("denied");
    router.replace("/(tabs)/community" as never);
  }, [router]);

  const refreshAdminDashboard = useCallback(async () => {
    const [stateRes, statsRes, subsRes, convRes, actRes, bcs] = await Promise.all([
      fetchAdminControlState(),
      fetchAdminStats(),
      fetchPendingAdSubmissions(),
      fetchAdminConversations(),
      fetchAdminActivations(),
      fetchBroadcasts(),
    ]);
    if (
      stateRes.unauthorized ||
      statsRes.unauthorized ||
      subsRes.unauthorized ||
      convRes.unauthorized ||
      actRes.unauthorized
    ) {
      handleUnauthorized();
      return;
    }
    if (stateRes.ok && stateRes.config) {
      setDraft(stateRes.config);
      setVpBlockedText(stateRes.config.videoPolicy.blockedKeywords.join("، "));
      setVpAllowedText(stateRes.config.videoPolicy.allowedKeywords.join("، "));
      setVpMaxDurText(String(stateRes.config.videoPolicy.maxDurationMinutes || 0));
      setAgWaText(stateRes.config.activationGate.adminWhatsapp);
      setAgMsgText(stateRes.config.activationGate.message);
    }
    if (statsRes.ok && statsRes.stats) setStats(statsRes.stats);
    if (subsRes.ok) setPendingSubmissions(subsRes.submissions);
    if (convRes.ok) setConversations(convRes.conversations);
    if (actRes.ok) {
      setActivationRequests(actRes.requests);
      setActivationPendingCount(actRes.pendingCount);
    }
    setBroadcasts(bcs);
  }, [handleUnauthorized]);

  const persistActivationGatePatch = async (
    patch: Partial<ActivationGateConfig>,
    successMsg: string,
  ) => {
    if (saving) return;
    setSaving(true);
    setStatusIsWarning(false);
    try {
      const res = await saveAdminActivationGate({
        ...draft.activationGate,
        adminWhatsapp: agWaText.trim() || draft.activationGate.adminWhatsapp,
        message: agMsgText.trim() || draft.activationGate.message,
        ...patch,
      });
      if (res.unauthorized) {
        handleUnauthorized();
        return;
      }
      if (res.ok && res.config) {
        setDraft(res.config);
        setAgWaText(res.config.activationGate.adminWhatsapp);
        setAgMsgText(res.config.activationGate.message);
        setStatusMsg(successMsg);
      } else {
        setStatusIsWarning(true);
        setStatusMsg(res.error || "تعذّر حفظ إعدادات التفعيل.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleApproveActivation = async (item: AdminActivationItem) => {
    if (saving) return;
    setSaving(true);
    setStatusIsWarning(false);
    try {
      const targetMax = draft.activationGate.maxDevicesPerCode || 1;
      const targetScope = draft.activationGate.allowedPlatforms || "both";
      const res = await approveAdminActivation(item.deviceId, {
        maxDevices: targetMax,
        allowedPlatforms: targetScope,
      });
      if (res.unauthorized) {
        handleUnauthorized();
        return;
      }
      if (res.ok && res.activationCode) {
        const usedMax = res.maxDevices ?? targetMax;
        const usedScope = res.allowedPlatforms ?? targetScope;
        setStatusMsg(
          `تمت الموافقة وتوليد الكود: ${res.activationCode} (${maxDevicesLabel(usedMax)} · ${allowedPlatformsLabel(usedScope)}) ✓`,
        );
        await refreshAdminDashboard();
        if (res.whatsappSendUrl) {
          Alert.alert(
            "تمت الموافقة وتوليد كود التفعيل",
            `الكود الخاص بالرقم ${item.phone} هو:\n\n${res.activationCode}\n\nالصلاحية: ${maxDevicesLabel(usedMax)} (${allowedPlatformsLabel(usedScope)})\n\nهل تريد فتح واتساب الآن لإرسال الكود للمستخدم؟`,
            [
              { text: "لاحقًا", style: "cancel" },
              {
                text: "إرسال عبر واتساب",
                onPress: () => void Linking.openURL(res.whatsappSendUrl!).catch(() => undefined),
              },
            ],
          );
        }
      } else {
        setStatusIsWarning(true);
        setStatusMsg(res.error || "تعذّر الموافقة على الطلب.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDirectActivate = async (deviceId: string) => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await directActivateAdminDevice(deviceId);
      if (res.unauthorized) { handleUnauthorized(); return; }
      if (res.ok) {
        setStatusIsWarning(false);
        setStatusMsg("تم تفعيل الجهاز مباشرةً للتحميل ✓");
        await refreshAdminDashboard();
      } else {
        setStatusIsWarning(true);
        setStatusMsg(res.error || "تعذّر تفعيل الجهاز.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleBlockActivation = async (deviceId: string) => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await blockAdminActivation(deviceId);
      if (res.unauthorized) { handleUnauthorized(); return; }
      if (res.ok) {
        setStatusIsWarning(false);
        setStatusMsg("تم إيقاف صلاحية التحميل لهذا الجهاز ✓");
        await refreshAdminDashboard();
      } else {
        setStatusIsWarning(true);
        setStatusMsg(res.error || "تعذّر إيقاف الجهاز.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteActivation = async (deviceId: string) => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await deleteAdminActivation(deviceId);
      if (res.unauthorized) { handleUnauthorized(); return; }
      if (res.ok) {
        setStatusIsWarning(false);
        setStatusMsg("تم حذف طلب التفعيل ✓");
        await refreshAdminDashboard();
      }
    } finally {
      setSaving(false);
    }
  };

  const updatePolicyDraft = (patch: Partial<VideoDownloadPolicy>) => {
    setDraft((prev) => ({
      ...prev,
      videoPolicy: {
        ...prev.videoPolicy,
        ...patch,
      },
    }));
  };

  const togglePolicyCategory = (key: VideoCategoryKey) => {
    setDraft((prev) => ({
      ...prev,
      videoPolicy: {
        ...prev.videoPolicy,
        categories: {
          ...prev.videoPolicy.categories,
          [key]: prev.videoPolicy.categories[key] === false,
        },
      },
    }));
  };

  const setAllPolicyCategories = (allowed: boolean) => {
    setDraft((prev) => {
      const nextCats = { ...prev.videoPolicy.categories };
      for (const item of VIDEO_CATEGORY_CATALOG) {
        nextCats[item.key] = allowed;
      }
      return {
        ...prev,
        videoPolicy: {
          ...prev.videoPolicy,
          categories: nextCats,
        },
      };
    });
  };

  const persistVideoPolicyPatch = async (
    patch: Partial<VideoDownloadPolicy>,
    successMessage: string,
  ): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    setStatusIsWarning(false);
    const maxMin = Number.parseInt(vpMaxDurText.trim() || "0", 10);
    const payload: VideoDownloadPolicy = {
      ...draft.videoPolicy,
      maxDurationMinutes: Number.isFinite(maxMin) && maxMin > 0 ? Math.min(1440, maxMin) : 0,
      blockedKeywords: parseKeywordsInput(vpBlockedText),
      allowedKeywords: parseKeywordsInput(vpAllowedText),
      ...patch,
    };
    try {
      const res = await saveAdminVideoPolicy(payload);
      if (res.unauthorized) {
        handleUnauthorized();
        return false;
      }
      if (res.ok && res.config) {
        setDraft(res.config);
        setVpBlockedText(res.config.videoPolicy.blockedKeywords.join("، "));
        setVpAllowedText(res.config.videoPolicy.allowedKeywords.join("، "));
        setVpMaxDurText(String(res.config.videoPolicy.maxDurationMinutes || 0));
        setStatusMsg(successMessage);
        return true;
      }
      setStatusIsWarning(true);
      setStatusMsg(res.error || "تعذّر حفظ التعديلات على السيرفر.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveVideoPolicy = async () => {
    await persistVideoPolicyPatch(
      {},
      "تم حفظ سياسة الفيديوهات وقائمة المنع وتطبيقها فورًا على الموبايل والكمبيوتر ✓",
    );
  };

  const handleAddBlockedUrl = async () => {
    const raw = newBlockedUrlInput.trim();
    if (!raw) return;
    const parsed = parseBlockedUrlsInput(raw);
    if (parsed.length === 0) {
      setStatusIsWarning(true);
      setStatusMsg("أدخل رابط فيديو أو قناة أو موقع صالحًا (مثال: https://youtu.be/... أو youtube.com/@channel أو @اسم_الحساب).");
      return;
    }
    const merged = parseBlockedUrlsInput([...(draft.videoPolicy.blockedUrls || []), ...parsed]);
    const ok = await persistVideoPolicyPatch(
      { blockedUrls: merged, customRulesEnabled: true },
      "تمت إضافة الرابط إلى قائمة المنع وتفعيله فورًا ✓",
    );
    if (ok) setNewBlockedUrlInput("");
  };

  const handleRemoveBlockedUrl = async (urlItem: string) => {
    const next = (draft.videoPolicy.blockedUrls || []).filter((u) => u !== urlItem);
    await persistVideoPolicyPatch({ blockedUrls: next }, "تم حذف الرابط من قائمة المنع ✓");
  };

  const handleAddBlockedWord = async () => {
    const raw = newBlockedWordInput.trim();
    if (!raw) return;
    const parsed = parseKeywordsInput(raw);
    if (parsed.length === 0) return;
    const merged = parseKeywordsInput([...(draft.videoPolicy.blockedKeywords || []), ...parsed]);
    const ok = await persistVideoPolicyPatch(
      { blockedKeywords: merged, customRulesEnabled: true },
      "تمت إضافة الكلمة إلى قائمة المنع وتفعيلها فورًا ✓",
    );
    if (ok) setNewBlockedWordInput("");
  };

  const handleRemoveBlockedWord = async (wordItem: string) => {
    const next = (draft.videoPolicy.blockedKeywords || []).filter((w) => w !== wordItem);
    await persistVideoPolicyPatch({ blockedKeywords: next }, "تم حذف الكلمة من قائمة المنع ✓");
  };

  const handleAddBlockedPhrase = async () => {
    const raw = newBlockedPhraseInput.trim();
    if (!raw) return;
    const parsed = parsePhrasesInput(raw);
    if (parsed.length === 0) return;
    const merged = parsePhrasesInput([...(draft.videoPolicy.blockedPhrases || []), ...parsed]);
    const ok = await persistVideoPolicyPatch(
      { blockedPhrases: merged, customRulesEnabled: true },
      "تمت إضافة الجملة/العبارة إلى قائمة المنع وتفعيلها فورًا ✓",
    );
    if (ok) setNewBlockedPhraseInput("");
  };

  const handleRemoveBlockedPhrase = async (phraseItem: string) => {
    const next = (draft.videoPolicy.blockedPhrases || []).filter((p) => p !== phraseItem);
    await persistVideoPolicyPatch({ blockedPhrases: next }, "تم حذف الجملة من قائمة المنع ✓");
  };

  const handleAddAllowedUrl = async () => {
    const raw = newAllowedUrlInput.trim();
    if (!raw) return;
    const parsed = parseBlockedUrlsInput(raw);
    if (parsed.length === 0) {
      setStatusIsWarning(true);
      setStatusMsg("أدخل رابط فيديو أو قناة أو موقع صالحًا (مثال: https://youtu.be/... أو youtube.com/@channel أو @اسم_الحساب).");
      return;
    }
    const merged = parseBlockedUrlsInput([...(draft.videoPolicy.allowedUrls || []), ...parsed]);
    const ok = await persistVideoPolicyPatch(
      { allowedUrls: merged, customRulesEnabled: true },
      "تمت إضافة الرابط إلى قائمة المسموحات وتفعيله فورًا ✓",
    );
    if (ok) setNewAllowedUrlInput("");
  };

  const handleRemoveAllowedUrl = async (urlItem: string) => {
    const next = (draft.videoPolicy.allowedUrls || []).filter((u) => u !== urlItem);
    await persistVideoPolicyPatch({ allowedUrls: next }, "تم حذف الرابط من قائمة المسموحات ✓");
  };

  const handleAddAllowedWord = async () => {
    const raw = newAllowedWordInput.trim();
    if (!raw) return;
    const parsed = parseKeywordsInput(raw);
    if (parsed.length === 0) return;
    const merged = parseKeywordsInput([...(draft.videoPolicy.allowedKeywords || []), ...parsed]);
    const ok = await persistVideoPolicyPatch(
      { allowedKeywords: merged, customRulesEnabled: true },
      "تمت إضافة الكلمة إلى قائمة المسموحات وتفعيلها فورًا ✓",
    );
    if (ok) setNewAllowedWordInput("");
  };

  const handleRemoveAllowedWord = async (wordItem: string) => {
    const next = (draft.videoPolicy.allowedKeywords || []).filter((w) => w !== wordItem);
    await persistVideoPolicyPatch({ allowedKeywords: next }, "تم حذف الكلمة من قائمة المسموحات ✓");
  };

  const handleAddAllowedPhrase = async () => {
    const raw = newAllowedPhraseInput.trim();
    if (!raw) return;
    const parsed = parsePhrasesInput(raw);
    if (parsed.length === 0) return;
    const merged = parsePhrasesInput([...(draft.videoPolicy.allowedPhrases || []), ...parsed]);
    const ok = await persistVideoPolicyPatch(
      { allowedPhrases: merged, customRulesEnabled: true },
      "تمت إضافة الجملة/العبارة إلى قائمة المسموحات وتفعيلها فورًا ✓",
    );
    if (ok) setNewAllowedPhraseInput("");
  };

  const handleRemoveAllowedPhrase = async (phraseItem: string) => {
    const next = (draft.videoPolicy.allowedPhrases || []).filter((p) => p !== phraseItem);
    await persistVideoPolicyPatch({ allowedPhrases: next }, "تم حذف الجملة من قائمة المسموحات ✓");
  };

  useEffect(() => {
    let active = true;
    const unsubSync = subscribeRemoteSyncStatus((st) => setSyncStatus(st));
    void verifyAdminSessionWithServer().then(async (res) => {
      if (!active) return;
      if (!res.ok) {
        setAuthState("denied");
        router.replace("/(tabs)/community" as never);
        return;
      }
      setAdminEmail(res.email || "");
      setAuthState("authorized");
      await refreshAdminDashboard();
    });
    return () => {
      active = false;
      unsubSync();
    };
  }, [refreshAdminDashboard, router]);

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
    setStatusMsg("جارٍ فحص التحديثات التلقائية...");
    try {
      const outcome = await applyAvailableUpdate(Updates, () => {
        setStatusMsg("تم تنزيل التحديث الجديد، جارٍ إعادة التشغيل الآن...");
      });
      if (outcome === "up-to-date") {
        setStatusMsg("التطبيق يعمل بالفعل على أحدث نسخة ✓");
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

  const handleLogout = async () => {
    await logoutAdmin();
    router.replace("/(tabs)/community" as never);
  };

  if (authState === "checking") {
    return (
      <SafeAreaView edges={["top", "left", "right", "bottom"]} style={{ flex: 1, backgroundColor: C.paper, alignItems: "center", justifyContent: "center", gap: 10 }}>
        <ActivityIndicator size="large" color={C.green} />
        <Text style={{ color: C.ink, fontSize: 13, fontWeight: "700" }}>جارٍ التحقق من صلاحية المسؤول...</Text>
      </SafeAreaView>
    );
  }

  if (authState !== "authorized") {
    return null;
  }

  const persistConfig = async (next: AppControlConfig, message = "تم حفظ التغييرات") => {
    setSaving(true);
    setStatusMsg("");
    setStatusIsWarning(false);
    try {
      const res = await saveAdminControlConfig(next);
      if (res.unauthorized) {
        handleUnauthorized();
        return;
      }
      setDraft(res.config);
      if (res.syncedRemote) {
        setStatusIsWarning(false);
        setStatusMsg(`${message} ✓`);
        void fetchAdminStats().then((sRes) => {
          if (sRes.ok && sRes.stats) setStats(sRes.stats);
        });
      } else {
        setStatusIsWarning(true);
        setStatusMsg("تعذّر مزامنة التعديلات مع السيرفر.");
      }
    } finally {
      setSaving(false);
    }
  };

  const openNewAd = () => {
    setEditingAdId(null);
    setApprovingSubId(null);
    setAdType("banner");
    setAdDurationDays(7);
    setAdPermanent(false);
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
    setAdModalOpen(true);
  };

  const openEditAd = (ad: AdBannerItem) => {
    setEditingAdId(ad.id);
    setApprovingSubId(null);
    setAdType(ad.adType || (ad.flashMediaUrl ? "video" : ad.banners?.length ? "banner" : "text"));
    const days = ad.durationDays ?? null;
    setAdPermanent(!days);
    const isPreset = days ? AD_DURATION_PRESETS.some((p) => p.days === days) : false;
    setAdDurationDays(days || 7);
    setAdUseCustomDays(Boolean(days && !isPreset));
    setAdCustomDays(days && !isPreset ? String(days) : "");
    setAdTitle(ad.title);
    setAdSubtitle(ad.subtitle);
    setAdFullDescription(ad.fullDescription || "");
    setAdAdvertiserName(ad.advertiserName || "");
    setAdPromoCode(ad.promoCode || "");
    setAdContactPhone(ad.contactPhone || DEFAULT_ADVERTISER_WHATSAPP);
    setAdCta(ad.ctaText);
    setAdTargetUrl(ad.targetUrl);
    setAdBannerDraftUrl("");
    setAdBanners(ad.banners?.length ? ad.banners : ad.imageUrl ? [ad.imageUrl] : []);
    setAdFlashMediaUrl(ad.flashMediaUrl || "");
    setAdFlashStyle(ad.flashStyle || "pulse");
    setAdOpenMode(ad.openMode || "landing");
    setAdBadge(ad.badgeText);
    setAdAccent(ad.accentColor);
    setAdPlacement(ad.placement);
    setAdModalOpen(true);
  };

  const openApproveSubmissionModal = (sub: AdSubmissionItem) => {
    setEditingAdId(null);
    setApprovingSubId(sub.id);
    setAdType(sub.adType);
    const isPreset = AD_DURATION_PRESETS.some((p) => p.days === sub.requestedDays);
    setAdPermanent(false);
    setAdDurationDays(sub.requestedDays);
    setAdUseCustomDays(!isPreset);
    setAdCustomDays(isPreset ? "" : String(sub.requestedDays));
    setAdTitle(sub.title);
    setAdSubtitle(sub.subtitle);
    setAdFullDescription(sub.fullDescription);
    setAdAdvertiserName(sub.advertiserName);
    setAdPromoCode(sub.promoCode);
    setAdContactPhone(sub.contactPhone || DEFAULT_ADVERTISER_WHATSAPP);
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
    setAdModalOpen(true);
  };

  const addBannerUrlToList = () => {
    const clean = adBannerDraftUrl.trim();
    if (!clean) return;
    if (!/^https?:\/\//i.test(clean) && !clean.startsWith("file://")) {
      Alert.alert("رابط غير صالح", "أدخل رابط صورة يبدأ بـ https:// أو اختر صورة من الهاتف.");
      return;
    }
    setAdBanners((prev) => Array.from(new Set([...prev, clean])).slice(0, 10));
    setAdBannerDraftUrl("");
  };

  const pickBannerImageFromDevice = async () => {
    if (uploadingMedia) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ["image/*"],
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setUploadingMedia(true);
      setMediaUploadNote("جارٍ رفع صورة البنر إلى السيرفر...");
      const uploaded = await uploadAdMediaFile(asset.uri, asset.name, asset.size, asset.mimeType);
      if (uploaded.url && uploaded.uploadedRemote) {
        setAdBanners((prev) => Array.from(new Set([...prev, uploaded.url])).slice(0, 10));
        setMediaUploadNote("تم رفع الصورة بنجاح ✓");
      } else {
        Alert.alert("تعذّر الرفع", uploaded.error || "حدث خطأ أثناء رفع الصورة.");
        setMediaUploadNote("");
      }
    } finally {
      setUploadingMedia(false);
    }
  };

  const pickFlashMediaFromDevice = async () => {
    if (uploadingMedia) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ["video/*", "image/gif", "image/*"],
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setUploadingMedia(true);
      setMediaUploadNote("جارٍ رفع الفيديو/الفلاش (حتى 20 ميجابايت)...");
      const uploaded = await uploadAdMediaFile(asset.uri, asset.name, asset.size, asset.mimeType);
      if (uploaded.url && uploaded.uploadedRemote) {
        setAdFlashMediaUrl(uploaded.url);
        setMediaUploadNote("تم رفع الملف بنجاح ✓");
      } else {
        Alert.alert("تعذّر الرفع", uploaded.error || "تأكد أن حجم الملف 20 ميجابايت أو أقل.");
        setMediaUploadNote("");
      }
    } finally {
      setUploadingMedia(false);
    }
  };

  const saveAdModal = async () => {
    if (!adTitle.trim()) {
      Alert.alert("بيانات ناقصة", "أدخل عنوان الإعلان أولًا.");
      return;
    }
    const mergedBanners = adBannerDraftUrl.trim()
      ? Array.from(new Set([...adBanners, adBannerDraftUrl.trim()])).slice(0, 10)
      : adBanners;
    const effectiveDays = adPermanent
      ? null
      : clampDurationDays(adUseCustomDays ? Number(adCustomDays) : adDurationDays, 7);

    const payload = {
      adType,
      title: adTitle.trim(),
      subtitle: adSubtitle.trim(),
      fullDescription: adFullDescription.trim(),
      advertiserName: adAdvertiserName.trim(),
      promoCode: adPromoCode.trim(),
      contactPhone: adContactPhone.trim(),
      ctaText: adCta.trim() || "عرض الإعلان",
      targetUrl: adTargetUrl.trim(),
      imageUrl: mergedBanners[0] || "",
      banners: mergedBanners,
      flashMediaUrl: adFlashMediaUrl.trim(),
      flashStyle: adFlashStyle,
      openMode: adOpenMode,
      badgeText: adBadge.trim() || adContentTypeLabel(adType),
      accentColor: adAccent,
      placement: adPlacement,
      permanent: adPermanent,
      durationDays: effectiveDays,
    };

    setSaving(true);
    try {
      if (approvingSubId) {
        const res = await approveAdSubmission(approvingSubId, payload);
        if (res.unauthorized) {
          handleUnauthorized();
          return;
        }
        if (res.ok && res.config) {
          setDraft(res.config);
          setAdModalOpen(false);
          setApprovingSubId(null);
          setStatusIsWarning(false);
          setStatusMsg("تم اعتماد ونشر طلب الإعلان بنجاح ✓");
          void refreshAdminDashboard();
        } else {
          Alert.alert("تعذّر الاعتماد", res.error || "حاول مجددًا.");
        }
        return;
      }

      if (editingAdId) {
        const res = await updateAdminAd(editingAdId, payload);
        if (res.unauthorized) {
          handleUnauthorized();
          return;
        }
        if (res.ok && res.config) {
          setDraft(res.config);
          setAdModalOpen(false);
          setStatusIsWarning(false);
          setStatusMsg("تم تحديث الإعلان بنجاح ✓");
          void refreshAdminDashboard();
        } else {
          Alert.alert("تعذّر التحديث", res.error || "حاول مجددًا.");
        }
        return;
      }

      // New ad -> Created as PENDING (hidden from users until Admin clicks "اعتماد ونشر")
      const res = await createAdminAd(payload);
      if (res.unauthorized) {
        handleUnauthorized();
        return;
      }
      if (res.ok && res.config) {
        setDraft(res.config);
        setAdModalOpen(false);
        setStatusIsWarning(false);
        setStatusMsg("تم حفظ الإعلان كمسودة بانتظار الاعتماد — اضغط «اعتماد ونشر» ليظهر للمستخدمين.");
        void refreshAdminDashboard();
      } else {
        Alert.alert("تعذّر الإضافة", res.error || "حاول مجددًا.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleApprovePendingAd = async (ad: AdBannerItem) => {
    setSaving(true);
    try {
      const res = await approveAndPublishAdminAd(ad.id, {
        durationDays: ad.durationDays ?? 7,
        permanent: ad.durationDays === null,
      });
      if (res.unauthorized) {
        handleUnauthorized();
        return;
      }
      if (res.ok && res.config) {
        setDraft(res.config);
        setStatusIsWarning(false);
        setStatusMsg(`تم اعتماد ونشر «${ad.title}» للمستخدمين فورًا ✓`);
        void refreshAdminDashboard();
      } else {
        Alert.alert("تعذّر الاعتماد", res.error || "حاول مجددًا.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAd = async (ad: AdBannerItem) => {
    if (ad.approvalStatus === "pending") {
      Alert.alert("بانتظار الاعتماد", "اضغط زر «اعتماد ونشر» أولًا لكي يظهر الإعلان للمستخدمين.");
      return;
    }
    const res = await toggleAdminAdActive(ad.id, !ad.isActive);
    if (res.unauthorized) {
      handleUnauthorized();
      return;
    }
    if (res.ok && res.config) {
      setDraft(res.config);
      setStatusIsWarning(false);
      setStatusMsg(ad.isActive ? "تم تعطيل الإعلان وإخفاؤه من التطبيق ✓" : "تم تفعيل الإعلان ✓");
      void refreshAdminDashboard();
    }
  };

  const handleDeleteAd = (adId: string) => {
    Alert.alert("حذف الإعلان", "هل تريد حذف هذا الإعلان نهائيًا؟", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "حذف",
        style: "destructive",
        onPress: () => {
          void deleteAdminAd(adId).then((res) => {
            if (res.unauthorized) {
              handleUnauthorized();
              return;
            }
            if (res.ok && res.config) {
              setDraft(res.config);
              setStatusIsWarning(false);
              setStatusMsg("تم حذف الإعلان ✓");
              void refreshAdminDashboard();
            }
          });
        },
      },
    ]);
  };

  const handleDeleteSubmission = (subId: string) => {
    Alert.alert("حذف طلب الإعلان", "هل تريد رفض وحذف هذا الطلب؟", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "حذف",
        style: "destructive",
        onPress: () => {
          void deleteAdSubmission(subId).then((res) => {
            if (res.unauthorized) {
              handleUnauthorized();
              return;
            }
            if (res.ok) {
              setPendingSubmissions((prev) => prev.filter((item) => item.id !== subId));
              setStatusMsg("تم حذف طلب الإعلان ✓");
              void refreshAdminDashboard();
            }
          });
        },
      },
    ]);
  };

  const handleSendBroadcast = async () => {
    if ((!bcTitle.trim() && !bcBody.trim()) || sendingBc) return;
    setSendingBc(true);
    try {
      const res = await sendAdminBroadcast(bcTitle.trim(), bcBody.trim());
      if (res.unauthorized) {
        handleUnauthorized();
        return;
      }
      if (res.ok && res.broadcast) {
        setBroadcasts((prev) => [res.broadcast!, ...prev]);
        setBcTitle("");
        setBcBody("");
        setStatusIsWarning(false);
        setStatusMsg("تم إرسال الرسالة العامة لجميع المستخدمين ✓");
      } else {
        Alert.alert("تعذّر الإرسال", res.error || "حاول مجددًا.");
      }
    } finally {
      setSendingBc(false);
    }
  };

  const handleDeleteBroadcast = (id: string) => {
    void deleteAdminBroadcast(id).then((res) => {
      if (res.unauthorized) {
        handleUnauthorized();
        return;
      }
      if (res.ok) {
        setBroadcasts((prev) => prev.filter((b) => b.id !== id));
        setStatusMsg("تم حذف الرسالة العامة ✓");
      }
    });
  };

  const handleOpenConversation = (conv: DeviceConversation) => {
    setSelectedDeviceId(conv.deviceId);
    setReplyText("");
    if (conv.unreadByAdmin > 0) {
      void markAdminConversationRead(conv.deviceId).then(() => {
        setConversations((prev) =>
          prev.map((c) => (c.deviceId === conv.deviceId ? { ...c, unreadByAdmin: 0 } : c)),
        );
        void fetchAdminStats().then((sRes) => {
          if (sRes.ok && sRes.stats) setStats(sRes.stats);
        });
      });
    }
  };

  const handleSendReply = async () => {
    if (!selectedDeviceId || !replyText.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const res = await replyAdminConversation(selectedDeviceId, replyText.trim());
      if (res.unauthorized) {
        handleUnauthorized();
        return;
      }
      if (res.ok && res.conversation) {
        setConversations((prev) =>
          prev.map((c) => (c.deviceId === selectedDeviceId ? res.conversation! : c)),
        );
        setReplyText("");
        setStatusIsWarning(false);
        setStatusMsg("تم إرسال الرد إلى جهاز المستخدم بنجاح ✓");
        void fetchAdminStats().then((sRes) => {
          if (sRes.ok && sRes.stats) setStats(sRes.stats);
        });
      } else {
        Alert.alert("تعذّر الرد", res.error || "حاول مجددًا.");
      }
    } finally {
      setSendingReply(false);
    }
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
    if (!itemTitle.trim()) {
      Alert.alert("بيانات ناقصة", "أدخل عنوان العنصر أولًا.");
      return;
    }
    const existing = draft.customItems.find((i) => i.id === editingItemId);
    const updatedItem: CustomShortcutItem = {
      id: editingItemId || `item-${Date.now().toString(36)}`,
      title: itemTitle.trim(),
      subtitle: itemSubtitle.trim(),
      url: itemUrl.trim(),
      icon: itemIcon,
      isActive: existing ? existing.isActive : true,
    };
    const nextItems = editingItemId
      ? draft.customItems.map((i) => (i.id === editingItemId ? updatedItem : i))
      : [updatedItem, ...draft.customItems];
    setItemModalOpen(false);
    await persistConfig({ ...draft, customItems: nextItems }, editingItemId ? "تم تحديث العنصر" : "تمت إضافة العنصر");
  };

  const toggleItemActive = async (id: string) => {
    const nextItems = draft.customItems.map((i) => (i.id === id ? { ...i, isActive: !i.isActive } : i));
    await persistConfig({ ...draft, customItems: nextItems }, "تم تحديث حالة العنصر");
  };

  const deleteItem = (id: string) => {
    const nextItems = draft.customItems.filter((i) => i.id !== id);
    void persistConfig({ ...draft, customItems: nextItems }, "تم حذف العنصر");
  };

  const togglePlatform = async (key: SupportedPlatformKey) => {
    await persistConfig(
      { ...draft, enabledPlatforms: { ...draft.enabledPlatforms, [key]: !draft.enabledPlatforms[key] } },
      `تم تحديث حالة ${key}`,
    );
  };

  const activeConversation = selectedDeviceId
    ? conversations.find((c) => c.deviceId === selectedDeviceId) ?? null
    : null;

  return (
    <SafeAreaView edges={["top", "left", "right", "bottom"]} style={{ flex: 1, backgroundColor: C.paper }}>
      {/* Top Bar */}
      <View style={s.topBar}>
        <Pressable onPress={goBackSafely} style={s.backBtn}>
          <MaterialCommunityIcons name="arrow-right" size={18} color={C.ink} />
          <Text style={s.backText}>رجوع</Text>
        </Pressable>
        <View style={s.topTitleBox}>
          <Text style={s.topTitle} numberOfLines={1}>لوحة تحكم المسؤول</Text>
          <Text style={s.topSub} numberOfLines={1}>{adminEmail || "إدارة محمية من السيرفر"}</Text>
        </View>
        <View style={{ flexDirection: "row-reverse", gap: 6 }}>
          <Pressable
            onPress={() => void handleManualOtaCheck()}
            disabled={checkingOta}
            style={[s.otaTopBtn, checkingOta && { opacity: 0.65 }]}
          >
            <MaterialCommunityIcons name="cloud-sync-outline" size={15} color={C.white} />
            <Text style={s.otaTopBtnText}>{checkingOta ? "..." : "تحديث"}</Text>
          </Pressable>
          <Pressable onPress={() => void handleLogout()} style={s.logoutTopBtn}>
            <MaterialCommunityIcons name="logout" size={15} color={C.danger} />
          </Pressable>
        </View>
      </View>

      {/* Stats Dashboard Strip */}
      <View style={s.statsGrid}>
        <View style={s.statBox}>
          <Text style={s.statVal}>{stats.totalDevices}</Text>
          <Text style={s.statLbl}>الأجهزة</Text>
        </View>
        <View style={s.statBox}>
          <Text style={s.statVal}>{stats.activeDevices24h}</Text>
          <Text style={s.statLbl}>نشط 24س</Text>
        </View>
        <View style={s.statBox}>
          <Text style={[s.statVal, { color: C.green }]}>{stats.visibleAds}</Text>
          <Text style={s.statLbl}>إعلان ظاهر</Text>
        </View>
        <View style={s.statBox}>
          <Text style={[s.statVal, stats.pendingAds > 0 && { color: "#B45309" }]}>{stats.pendingAds}</Text>
          <Text style={s.statLbl}>بانتظار اعتماد</Text>
        </View>
        <View style={s.statBox}>
          <Text style={[s.statVal, stats.unreadMessages > 0 && { color: C.danger }]}>{stats.unreadMessages}</Text>
          <Text style={s.statLbl}>رسائل جديدة</Text>
        </View>
      </View>

      {/* Admin Navigation Tabs */}
      <View style={s.tabsWrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={s.tabsScroll}
        contentContainerStyle={s.tabsRow}
      >
        {[
          { key: "ads", label: "الإعلانات", icon: "bullhorn-outline" },
          {
            key: "activations",
            label: activationPendingCount > 0 ? `التفعيلات (${activationPendingCount})` : "التفعيلات",
            icon: "whatsapp",
          },
          {
            key: "blocklist",
            label: (() => {
              const total =
                (draft.videoPolicy.blockedUrls?.length || 0) +
                (draft.videoPolicy.blockedKeywords?.length || 0) +
                (draft.videoPolicy.blockedPhrases?.length || 0) +
                (draft.videoPolicy.allowedUrls?.length || 0) +
                (draft.videoPolicy.allowedKeywords?.length || 0) +
                (draft.videoPolicy.allowedPhrases?.length || 0);
              return total > 0 ? `المنع والسماح (${total})` : "المنع والسماح";
            })(),
            icon: "shield-lock-outline",
          },
          { key: "policy", label: "أنواع الفيديو", icon: "filter-variant" },
          { key: "messages", label: stats.unreadMessages > 0 ? `الرسائل (${stats.unreadMessages})` : "الرسائل", icon: "message-text-outline" },
          { key: "requests", label: pendingSubmissions.length > 0 ? `طلبات (${pendingSubmissions.length})` : "الطلبات", icon: "clipboard-check-outline" },
          { key: "items", label: "الإضافات", icon: "view-grid-plus-outline" },
          { key: "app", label: "البرنامج", icon: "tune-variant" },
        ].map((item) => {
          const active = tab === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => {
                setTab(item.key as AdminTab);
                void refreshAdminDashboard();
              }}
              style={[s.tabBtn, active && s.tabBtnActive]}
            >
              <MaterialCommunityIcons name={item.icon as never} size={18} color={active ? C.white : C.greenDark} />
              <Text
                style={[s.tabText, active && s.tabTextActive]}
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      </View>

      {!!statusMsg && (
        <View style={[s.statusPill, statusIsWarning && s.statusPillWarning]}>
          <MaterialCommunityIcons
            name={statusIsWarning ? "alert-circle-outline" : "check-circle-outline"}
            size={15}
            color={statusIsWarning ? C.warnText : C.greenDark}
          />
          <Text style={[s.statusPillText, statusIsWarning && s.statusPillTextWarning]}>{statusMsg}</Text>
        </View>
      )}

      <ScrollView contentContainerStyle={s.page} showsVerticalScrollIndicator={false}>
        {/* TAB: PHONE / WHATSAPP ACTIVATION GATE */}
        {tab === "activations" && (
          <>
            <View style={s.card}>
              <View style={s.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>تفعيل التحميل برقم الهاتف والواتساب</Text>
                  <Text style={s.mutedNote}>
                    {draft.activationGate.enabled
                      ? "الميزة مفعّلة حاليًا — لا يُسمح بالتحميل إلا بعد تسجيل الرقم وموافقتك."
                      : "الميزة متوقفة حاليًا — جميع المستخدمين يمكنهم التحميل بحرية."}
                  </Text>
                </View>
                <Switch
                  value={draft.activationGate.enabled}
                  disabled={saving}
                  onValueChange={(v) =>
                    void persistActivationGatePatch(
                      { enabled: v },
                      v
                        ? "تم تفعيل اشتراط التفعيل عبر واتساب قبل التحميل ✓"
                        : "تم إيقاف اشتراط التفعيل — التحميل مفتوح الآن للجميع ✓",
                    )
                  }
                  trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                  thumbColor={draft.activationGate.enabled ? C.green : "#F4F6F5"}
                />
              </View>

              <Text style={s.fieldLabel}>رقم واتساب المسؤول (الذي يتواصل معه المستخدم)</Text>
              <TextInput
                value={agWaText}
                onChangeText={setAgWaText}
                placeholder="00201005352684"
                placeholderTextColor="#8B9B97"
                keyboardType="phone-pad"
                style={s.input}
                textAlign="left"
              />
              <Text style={s.fieldLabel}>الرسالة التي تظهر للمستخدم غير المفعّل</Text>
              <TextInput
                value={agMsgText}
                onChangeText={setAgMsgText}
                placeholder="التحميل مفعّل للمستخدمين المعتمدين فقط..."
                placeholderTextColor="#8B9B97"
                style={[s.input, { minHeight: 54, textAlignVertical: "top" }]}
                multiline
                textAlign="right"
              />

              <Text style={s.fieldLabel}>عدد الأجهزة المسموحة لكل كود (عند الموافقة)</Text>
              <View style={{ flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, marginBottom: 6 }}>
                {[1, 2, 3, 4, 5].map((num) => {
                  const active = (draft.activationGate.maxDevicesPerCode || 1) === num;
                  return (
                    <Pressable
                      key={num}
                      disabled={saving}
                      onPress={() =>
                        void persistActivationGatePatch(
                          { maxDevicesPerCode: num },
                          `تم ضبط عدد الأجهزة لكل كود على: ${maxDevicesLabel(num)} ✓`,
                        )
                      }
                      style={[
                        s.modeBtn,
                        { flex: 0, minWidth: 66, paddingHorizontal: 10 },
                        active && s.modeBtnActive,
                      ]}
                    >
                      <Text style={[s.modeBtnText, active && s.modeBtnTextActive]}>
                        {maxDevicesLabel(num)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={s.fieldLabel}>أين يعمل الكود عند إصداره؟</Text>
              <View style={{ flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                {(
                  [
                    { key: "both", label: "جوال وكمبيوتر" },
                    { key: "android", label: "جوال فقط" },
                    { key: "windows", label: "كمبيوتر فقط" },
                  ] as Array<{ key: ActivationAllowedPlatforms; label: string }>
                ).map((opt) => {
                  const active = (draft.activationGate.allowedPlatforms || "both") === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      disabled={saving}
                      onPress={() =>
                        void persistActivationGatePatch(
                          { allowedPlatforms: opt.key },
                          `تم ضبط صلاحية الكود على: ${opt.label} ✓`,
                        )
                      }
                      style={[s.modeBtn, { flex: 1, minWidth: 96 }, active && s.modeBtnActive]}
                    >
                      <Text style={[s.modeBtnText, active && s.modeBtnTextActive]}>{opt.label}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Pressable
                disabled={saving}
                onPress={() =>
                  void persistActivationGatePatch({}, "تم حفظ إعدادات التفعيل مع الحفاظ على جميع الإعدادات الأخرى ✓")
                }
                style={[s.addBtn, saving && { opacity: 0.6 }]}
              >
                <MaterialCommunityIcons name="content-save-check-outline" size={18} color={C.white} />
                <Text style={s.addBtnText}>حفظ إعدادات التفعيل</Text>
              </Pressable>
            </View>

            {(() => {
              const adminFilter: ActivationAdminFilter = draft.activationGate.adminListFilter || "all";
              const androidCount = activationRequests.filter((r) => r.platform !== "windows").length;
              const windowsCount = activationRequests.filter((r) => r.platform === "windows").length;
              const visibleRequests =
                adminFilter === "all"
                  ? activationRequests
                  : activationRequests.filter((r) =>
                      adminFilter === "windows" ? r.platform === "windows" : r.platform !== "windows",
                    );
              return (
                <View style={s.card}>
                  <View style={s.rowBetween}>
                    <Text style={s.cardTitle}>طلبات التفعيل والأجهزة ({visibleRequests.length})</Text>
                    <Pressable onPress={() => void refreshAdminDashboard()} style={[s.editBtn, { flex: 0, paddingHorizontal: 10 }]}>
                      <Text style={s.editBtnText}>تحديث</Text>
                    </Pressable>
                  </View>

                  <Text style={s.fieldLabel}>عرض الطلبات في قائمتك:</Text>
                  <View style={{ flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                    {(
                      [
                        { key: "all", label: `جوال وكمبيوتر (${activationRequests.length})` },
                        { key: "android", label: `جوال فقط (${androidCount})` },
                        { key: "windows", label: `كمبيوتر فقط (${windowsCount})` },
                      ] as Array<{ key: ActivationAdminFilter; label: string }>
                    ).map((opt) => {
                      const active = adminFilter === opt.key;
                      return (
                        <Pressable
                          key={opt.key}
                          disabled={saving}
                          onPress={() =>
                            void persistActivationGatePatch(
                              { adminListFilter: opt.key },
                              `تم تغيير العرض إلى: ${opt.label} ✓`,
                            )
                          }
                          style={[s.modeBtn, { flex: 1, minWidth: 96 }, active && s.modeBtnActive]}
                        >
                          <Text style={[s.modeBtnText, active && s.modeBtnTextActive]}>{opt.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {visibleRequests.length === 0 ? (
                    <Text style={s.mutedNote}>
                      {activationRequests.length === 0
                        ? "لا توجد طلبات تفعيل مسجّلة حتى الآن."
                        : "لا توجد طلبات مطابقة للتصفية الحالية."}
                    </Text>
                  ) : (
                    visibleRequests.map((item) => {
                      const isPending = item.status === "pending";
                      const isApproved = item.status === "approved";
                      const isActivated = item.status === "activated";
                      const isBlocked = item.status === "blocked";
                      const itemMax = item.maxDevices ?? 1;
                      const itemUsed = item.usedDevicesCount ?? (isActivated ? 1 : 0);
                      const itemScope = item.allowedPlatforms ?? "both";
                      return (
                        <View
                          key={item.deviceId}
                          style={[
                            s.itemCard,
                            isPending && { borderColor: "#FCD34D", backgroundColor: "#FFFDF5" },
                            isActivated && { borderColor: "#86EFAC", backgroundColor: "#F0FDF4" },
                            isBlocked && { borderColor: "#FECACA", backgroundColor: "#FFF5F5" },
                          ]}
                        >
                          <View style={s.rowBetween}>
                            <Text style={[s.itemTitle, { textAlign: "left" }]}>{item.phone}</Text>
                            <Text
                              style={[
                                s.metaChip,
                                isPending && { backgroundColor: C.warnBg, color: C.warnText },
                                isApproved && { backgroundColor: "#DBEAFE", color: "#1E40AF" },
                                isActivated && { backgroundColor: C.mint, color: C.greenDark },
                                isBlocked && { backgroundColor: C.dangerBg, color: C.danger },
                              ]}
                            >
                              {activationStatusLabel(item.status)}
                            </Text>
                          </View>
                          <View style={s.metaRow}>
                            {!!item.name && <Text style={s.metaChip}>الاسم: {item.name}</Text>}
                            <Text style={s.metaChip}>جهاز: {shortDeviceCode(item.deviceId)}</Text>
                            <Text style={s.metaChip}>{item.platform === "windows" ? "كمبيوتر" : "أندرويد"}</Text>
                            {!!item.activationCode && (
                              <Text style={[s.metaChip, { backgroundColor: "#152F35", color: C.white }]}>
                                الكود: {item.activationCode}
                              </Text>
                            )}
                            {!!item.activationCode && (
                              <Text style={s.metaChip}>
                                الأجهزة: {itemUsed}/{itemMax} · {allowedPlatformsLabel(itemScope)}
                              </Text>
                            )}
                          </View>

                      <View style={[s.actionRow, { flexWrap: "wrap" }]}>
                        <Pressable
                          disabled={saving}
                          onPress={() => void handleApproveActivation(item)}
                          style={[s.approvePublishBtnSmall, { minWidth: 130 }]}
                        >
                          <MaterialCommunityIcons name="key-outline" size={14} color={C.white} />
                          <Text style={s.approvePublishBtnText}>
                            {isApproved ? "تجديد الكود" : "موافقة وتوليد كود"}
                          </Text>
                        </Pressable>

                        {!!item.whatsappSendUrl && (
                          <Pressable
                            onPress={() => void Linking.openURL(item.whatsappSendUrl!).catch(() => undefined)}
                            style={[s.approvePublishBtnSmall, { backgroundColor: "#16A34A", minWidth: 130 }]}
                          >
                            <MaterialCommunityIcons name="whatsapp" size={15} color={C.white} />
                            <Text style={s.approvePublishBtnText}>إرسال الكود واتساب</Text>
                          </Pressable>
                        )}

                        {!isActivated && (
                          <Pressable
                            disabled={saving}
                            onPress={() => void handleDirectActivate(item.deviceId)}
                            style={[s.editBtn, { minWidth: 95 }]}
                          >
                            <Text style={s.editBtnText}>تفعيل مباشر</Text>
                          </Pressable>
                        )}

                        {!isBlocked && (
                          <Pressable
                            disabled={saving}
                            onPress={() => void handleBlockActivation(item.deviceId)}
                            style={[s.delBtn, { minWidth: 70 }]}
                          >
                            <Text style={s.delBtnText}>إيقاف</Text>
                          </Pressable>
                        )}

                        <Pressable
                          disabled={saving}
                          onPress={() => void handleDeleteActivation(item.deviceId)}
                          style={[s.previewBtn, { flex: 0, paddingHorizontal: 10 }]}
                        >
                          <MaterialCommunityIcons name="trash-can-outline" size={14} color={C.danger} />
                        </Pressable>
                      </View>
                    </View>
                  );
                })
              )}
            </View>
              );
            })()}
          </>
        )}

        {/* TAB: CUSTOM BLOCKLIST & ALLOWLIST (URLS, WORDS, PHRASES/SENTENCES) */}
        {tab === "blocklist" && (
          <>
            <View style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.cardTitle}>قائمة المنع والمسموحات</Text>
                <Switch
                  value={draft.videoPolicy.customRulesEnabled !== false}
                  onValueChange={(v) =>
                    void persistVideoPolicyPatch(
                      { customRulesEnabled: v },
                      v ? "تم تفعيل قائمة المنع والمسموحات ✓" : "تم إيقاف القواعد المخصصة مؤقتًا ✓",
                    )
                  }
                  trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                  thumbColor={draft.videoPolicy.customRulesEnabled !== false ? C.green : "#F4F6F5"}
                />
              </View>
              <Text style={s.mutedNote}>
                تحكّم في الروابط والكلمات والجمل الممنوعة أو المسموحة فورًا على الموبايل والكمبيوتر مع الحفاظ على جميع إعداداتك وإعلاناتك كما هي.
              </Text>

              {/* Sub-tab Switcher: Blocklist vs Allowlist */}
              <View style={s.actionRow}>
                <Pressable
                  onPress={() => setRulesSubTab("block")}
                  style={[
                    s.editBtn,
                    { paddingVertical: 10, borderWidth: 1, borderColor: "#FECACA", backgroundColor: "#FFF5F5" },
                    rulesSubTab === "block" && { backgroundColor: C.danger, borderColor: C.danger },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="shield-off-outline"
                    size={16}
                    color={rulesSubTab === "block" ? C.white : C.danger}
                  />
                  <Text
                    style={[
                      s.editBtnText,
                      { color: rulesSubTab === "block" ? C.white : C.danger },
                    ]}
                  >
                    قائمة المنع ({(draft.videoPolicy.blockedUrls?.length || 0) + (draft.videoPolicy.blockedKeywords?.length || 0) + (draft.videoPolicy.blockedPhrases?.length || 0)})
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setRulesSubTab("allow")}
                  style={[
                    s.editBtn,
                    { paddingVertical: 10, borderWidth: 1, borderColor: "#B7DEC9", backgroundColor: "#EAF4EE" },
                    rulesSubTab === "allow" && { backgroundColor: C.green, borderColor: C.green },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="shield-check-outline"
                    size={16}
                    color={rulesSubTab === "allow" ? C.white : C.greenDark}
                  />
                  <Text
                    style={[
                      s.editBtnText,
                      { color: rulesSubTab === "allow" ? C.white : C.greenDark },
                    ]}
                  >
                    قائمة المسموحات ({(draft.videoPolicy.allowedUrls?.length || 0) + (draft.videoPolicy.allowedKeywords?.length || 0) + (draft.videoPolicy.allowedPhrases?.length || 0)})
                  </Text>
                </Pressable>
              </View>

              <View style={s.metaRow}>
                {rulesSubTab === "block" ? (
                  <>
                    <Text style={s.metaChip}>روابط ممنوعة: {draft.videoPolicy.blockedUrls?.length || 0}</Text>
                    <Text style={s.metaChip}>كلمات ممنوعة: {draft.videoPolicy.blockedKeywords?.length || 0}</Text>
                    <Text style={s.metaChip}>جمل ممنوعة: {draft.videoPolicy.blockedPhrases?.length || 0}</Text>
                  </>
                ) : (
                  <>
                    <Text style={s.metaChip}>روابط مسموحة: {draft.videoPolicy.allowedUrls?.length || 0}</Text>
                    <Text style={s.metaChip}>كلمات مسموحة: {draft.videoPolicy.allowedKeywords?.length || 0}</Text>
                    <Text style={s.metaChip}>جمل مسموحة: {draft.videoPolicy.allowedPhrases?.length || 0}</Text>
                  </>
                )}
              </View>
            </View>

            {rulesSubTab === "block" ? (
              <>
                {/* 1. BLOCKED URLS */}
                <View style={s.card}>
                  <View style={s.rowBetween}>
                    <Text style={s.cardTitle}>١. منع روابط معينة (فيديو · قناة · حساب · موقع)</Text>
                    <MaterialCommunityIcons name="link-off" size={18} color={C.danger} />
                  </View>
                  <Text style={s.mutedNote}>
                    يمكنك لصق رابط فيديو محدد (يوتيوب، تيك توك، إنستجرام، فيسبوك، إكس)، أو رابط قناة/حساب مثل youtube.com/@channel أو @اسم_الحساب، أو موقع كامل.
                  </Text>
                  <TextInput
                    value={newBlockedUrlInput}
                    onChangeText={setNewBlockedUrlInput}
                    placeholder="https://youtu.be/... أو youtube.com/@channel أو @account"
                    placeholderTextColor="#8B9B97"
                    style={[s.input, { minHeight: 46 }]}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    textAlign="left"
                    multiline
                  />
                  <Pressable
                    disabled={saving || !newBlockedUrlInput.trim()}
                    onPress={() => void handleAddBlockedUrl()}
                    style={[s.addBtn, { backgroundColor: C.danger }, (saving || !newBlockedUrlInput.trim()) && { opacity: 0.55 }]}
                  >
                    <MaterialCommunityIcons name="plus-circle-outline" size={18} color={C.white} />
                    <Text style={s.addBtnText}>إضافة الرابط ومنعه فورًا</Text>
                  </Pressable>

                  {(draft.videoPolicy.blockedUrls || []).length === 0 ? (
                    <Text style={s.mutedNote}>لا توجد روابط مضافة في قائمة المنع حاليًا.</Text>
                  ) : (
                    (draft.videoPolicy.blockedUrls || []).map((u) => (
                      <View
                        key={u}
                        style={[s.itemCard, { backgroundColor: "#FFF5F5", borderColor: "#FECACA", paddingVertical: 9 }]}
                      >
                        <View style={s.rowBetween}>
                          <Text
                            style={[s.itemTitle, { textAlign: "left", fontSize: 12 }]}
                            numberOfLines={2}
                          >
                            {u}
                          </Text>
                          <Pressable
                            disabled={saving}
                            onPress={() => void handleRemoveBlockedUrl(u)}
                            style={[s.delBtn, { flex: 0, paddingHorizontal: 11, paddingVertical: 6 }]}
                          >
                            <MaterialCommunityIcons name="trash-can-outline" size={14} color={C.danger} />
                            <Text style={s.delBtnText}>حذف</Text>
                          </Pressable>
                        </View>
                      </View>
                    ))
                  )}
                </View>

                {/* 2. BLOCKED WORDS */}
                <View style={s.card}>
                  <View style={s.rowBetween}>
                    <Text style={s.cardTitle}>٢. منع كلمات معينة</Text>
                    <MaterialCommunityIcons name="alphabetical-off" size={18} color={C.danger} />
                  </View>
                  <Text style={s.mutedNote}>
                    يُمنع أي فيديو تظهر إحدى هذه الكلمات في عنوانه أو وصفه أو اسم القناة أو الملف (يمكن إدخال عدة كلمات مفصولة بفاصلة).
                  </Text>
                  <TextInput
                    value={newBlockedWordInput}
                    onChangeText={setNewBlockedWordInput}
                    placeholder="مثال: مهرجان، ريمكس، مقلب..."
                    placeholderTextColor="#8B9B97"
                    style={s.input}
                    textAlign="right"
                  />
                  <Pressable
                    disabled={saving || !newBlockedWordInput.trim()}
                    onPress={() => void handleAddBlockedWord()}
                    style={[s.addBtn, { backgroundColor: C.danger }, (saving || !newBlockedWordInput.trim()) && { opacity: 0.55 }]}
                  >
                    <MaterialCommunityIcons name="plus-circle-outline" size={18} color={C.white} />
                    <Text style={s.addBtnText}>إضافة الكلمة ومنعها فورًا</Text>
                  </Pressable>

                  {(draft.videoPolicy.blockedKeywords || []).length === 0 ? (
                    <Text style={s.mutedNote}>لا توجد كلمات مضافة في قائمة المنع حاليًا.</Text>
                  ) : (
                    <View style={s.chipsRow}>
                      {(draft.videoPolicy.blockedKeywords || []).map((w) => (
                        <Pressable
                          key={w}
                          disabled={saving}
                          onPress={() => void handleRemoveBlockedWord(w)}
                          style={{
                            flexDirection: "row-reverse",
                            alignItems: "center",
                            gap: 6,
                            backgroundColor: "#FEECEB",
                            borderWidth: 1,
                            borderColor: "#FCA5A5",
                            borderRadius: 10,
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                          }}
                        >
                          <Text style={{ color: C.danger, fontSize: 12.5, fontWeight: "800" }}>{w}</Text>
                          <MaterialCommunityIcons name="close-circle" size={15} color={C.danger} />
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>

                {/* 3. BLOCKED PHRASES / SENTENCES */}
                <View style={s.card}>
                  <View style={s.rowBetween}>
                    <Text style={s.cardTitle}>٣. منع جمل أو عبارات معينة</Text>
                    <MaterialCommunityIcons name="text-box-remove-outline" size={18} color={C.danger} />
                  </View>
                  <Text style={s.mutedNote}>
                    أضف جملة أو عبارة مكونة من عدة كلمات لمنع أي فيديو أو تحميل يحتوي على هذه الجملة (يمكن إضافة أكثر من جملة بوضع كل جملة في سطر).
                  </Text>
                  <TextInput
                    value={newBlockedPhraseInput}
                    onChangeText={setNewBlockedPhraseInput}
                    placeholder="مثال: مشهد محذوف من الفيلم&#10;لا يصلح للصغار"
                    placeholderTextColor="#8B9B97"
                    style={[s.input, { minHeight: 62, textAlignVertical: "top" }]}
                    multiline
                    textAlign="right"
                  />
                  <Pressable
                    disabled={saving || !newBlockedPhraseInput.trim()}
                    onPress={() => void handleAddBlockedPhrase()}
                    style={[s.addBtn, { backgroundColor: C.danger }, (saving || !newBlockedPhraseInput.trim()) && { opacity: 0.55 }]}
                  >
                    <MaterialCommunityIcons name="plus-circle-outline" size={18} color={C.white} />
                    <Text style={s.addBtnText}>إضافة الجملة ومنعها فورًا</Text>
                  </Pressable>

                  {(draft.videoPolicy.blockedPhrases || []).length === 0 ? (
                    <Text style={s.mutedNote}>لا توجد جمل أو عبارات مضافة في قائمة المنع حاليًا.</Text>
                  ) : (
                    (draft.videoPolicy.blockedPhrases || []).map((p) => (
                      <View
                        key={p}
                        style={[s.itemCard, { backgroundColor: "#FFF5F5", borderColor: "#FECACA", paddingVertical: 9 }]}
                      >
                        <View style={s.rowBetween}>
                          <Text style={s.itemTitle}>{p}</Text>
                          <Pressable
                            disabled={saving}
                            onPress={() => void handleRemoveBlockedPhrase(p)}
                            style={[s.delBtn, { flex: 0, paddingHorizontal: 11, paddingVertical: 6 }]}
                          >
                            <MaterialCommunityIcons name="trash-can-outline" size={14} color={C.danger} />
                            <Text style={s.delBtnText}>حذف</Text>
                          </Pressable>
                        </View>
                      </View>
                    ))
                  )}
                </View>

                {/* 4. CUSTOM BLOCK MESSAGE */}
                <View style={s.card}>
                  <Text style={s.cardTitle}>رسالة المنع التي تظهر للمستخدم</Text>
                  <TextInput
                    value={draft.videoPolicy.customBlockMessage}
                    onChangeText={(v) => updatePolicyDraft({ customBlockMessage: v })}
                    placeholder="تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا..."
                    placeholderTextColor="#8B9B97"
                    style={s.input}
                    textAlign="right"
                  />
                  <Pressable
                    disabled={saving}
                    onPress={() => void handleSaveVideoPolicy()}
                    style={[s.editBtn, { paddingVertical: 10 }, saving && { opacity: 0.6 }]}
                  >
                    <MaterialCommunityIcons name="content-save-check-outline" size={17} color={C.greenDark} />
                    <Text style={s.editBtnText}>حفظ رسالة المنع</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <View style={[s.card, { backgroundColor: "#ECFDF5", borderColor: "#A7F3D0" }]}>
                  <Text style={[s.mutedNote, { color: C.greenDark, fontWeight: "700" }]}>
                    أي رابط أو كلمة أو جملة تضيفها هنا يُسمح بتحميلها فورًا حتى لو كانت ضمن تصنيف مغلق أو وضع «السماح فقط بالمفعّل». فلتر الحماية الشرعية والممنوعات الصريحة تبقى مفعّلة دائمًا ولا يمكن تجاوزها.
                  </Text>
                </View>

                {/* 1. ALLOWED URLS */}
                <View style={s.card}>
                  <View style={s.rowBetween}>
                    <Text style={s.cardTitle}>١. روابط مسموحة (فيديو · قناة · حساب · موقع)</Text>
                    <MaterialCommunityIcons name="link-variant-plus" size={18} color={C.greenDark} />
                  </View>
                  <Text style={s.mutedNote}>
                    أضف رابط فيديو محدد أو رابط قناة/حساب أو موقع ليُسمح بتحميله مباشرةً على الموبايل والكمبيوتر.
                  </Text>
                  <TextInput
                    value={newAllowedUrlInput}
                    onChangeText={setNewAllowedUrlInput}
                    placeholder="https://youtu.be/... أو youtube.com/@channel أو @account"
                    placeholderTextColor="#8B9B97"
                    style={[s.input, { minHeight: 46 }]}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    textAlign="left"
                    multiline
                  />
                  <Pressable
                    disabled={saving || !newAllowedUrlInput.trim()}
                    onPress={() => void handleAddAllowedUrl()}
                    style={[s.addBtn, { backgroundColor: C.green }, (saving || !newAllowedUrlInput.trim()) && { opacity: 0.55 }]}
                  >
                    <MaterialCommunityIcons name="plus-circle-outline" size={18} color={C.white} />
                    <Text style={s.addBtnText}>إضافة الرابط إلى المسموحات</Text>
                  </Pressable>

                  {(draft.videoPolicy.allowedUrls || []).length === 0 ? (
                    <Text style={s.mutedNote}>لا توجد روابط مضافة في قائمة المسموحات حاليًا.</Text>
                  ) : (
                    (draft.videoPolicy.allowedUrls || []).map((u) => (
                      <View
                        key={u}
                        style={[s.itemCard, { backgroundColor: "#F0FDF4", borderColor: "#BBF7D0", paddingVertical: 9 }]}
                      >
                        <View style={s.rowBetween}>
                          <Text
                            style={[s.itemTitle, { textAlign: "left", fontSize: 12, color: C.greenDark }]}
                            numberOfLines={2}
                          >
                            {u}
                          </Text>
                          <Pressable
                            disabled={saving}
                            onPress={() => void handleRemoveAllowedUrl(u)}
                            style={[s.delBtn, { flex: 0, paddingHorizontal: 11, paddingVertical: 6 }]}
                          >
                            <MaterialCommunityIcons name="trash-can-outline" size={14} color={C.danger} />
                            <Text style={s.delBtnText}>حذف</Text>
                          </Pressable>
                        </View>
                      </View>
                    ))
                  )}
                </View>

                {/* 2. ALLOWED WORDS */}
                <View style={s.card}>
                  <View style={s.rowBetween}>
                    <Text style={s.cardTitle}>٢. كلمات مسموحة</Text>
                    <MaterialCommunityIcons name="check-decagram-outline" size={18} color={C.greenDark} />
                  </View>
                  <Text style={s.mutedNote}>
                    يُسمح بأي فيديو تحتوي عناوينه أو وصفه أو اسم قناته على إحدى هذه الكلمات (يمكن فصل عدة كلمات بفاصلة).
                  </Text>
                  <TextInput
                    value={newAllowedWordInput}
                    onChangeText={setNewAllowedWordInput}
                    placeholder="مثال: قرآن، شرح، محاضرة، درس..."
                    placeholderTextColor="#8B9B97"
                    style={s.input}
                    textAlign="right"
                  />
                  <Pressable
                    disabled={saving || !newAllowedWordInput.trim()}
                    onPress={() => void handleAddAllowedWord()}
                    style={[s.addBtn, { backgroundColor: C.green }, (saving || !newAllowedWordInput.trim()) && { opacity: 0.55 }]}
                  >
                    <MaterialCommunityIcons name="plus-circle-outline" size={18} color={C.white} />
                    <Text style={s.addBtnText}>إضافة الكلمة إلى المسموحات</Text>
                  </Pressable>

                  {(draft.videoPolicy.allowedKeywords || []).length === 0 ? (
                    <Text style={s.mutedNote}>لا توجد كلمات مضافة في قائمة المسموحات حاليًا.</Text>
                  ) : (
                    <View style={s.chipsRow}>
                      {(draft.videoPolicy.allowedKeywords || []).map((w) => (
                        <Pressable
                          key={w}
                          disabled={saving}
                          onPress={() => void handleRemoveAllowedWord(w)}
                          style={{
                            flexDirection: "row-reverse",
                            alignItems: "center",
                            gap: 6,
                            backgroundColor: "#E6F4EE",
                            borderWidth: 1,
                            borderColor: "#86D2BE",
                            borderRadius: 10,
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                          }}
                        >
                          <Text style={{ color: C.greenDark, fontSize: 12.5, fontWeight: "800" }}>{w}</Text>
                          <MaterialCommunityIcons name="close-circle" size={15} color={C.greenDark} />
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>

                {/* 3. ALLOWED PHRASES / SENTENCES */}
                <View style={s.card}>
                  <View style={s.rowBetween}>
                    <Text style={s.cardTitle}>٣. جمل أو عبارات مسموحة</Text>
                    <MaterialCommunityIcons name="text-box-check-outline" size={18} color={C.greenDark} />
                  </View>
                  <Text style={s.mutedNote}>
                    أضف جملة أو عبارة مكونة من عدة كلمات للسماح بتحميل أي فيديو يحتوي عليها (كل جملة في سطر).
                  </Text>
                  <TextInput
                    value={newAllowedPhraseInput}
                    onChangeText={setNewAllowedPhraseInput}
                    placeholder="مثال: دورة تعلم البرمجة للمبتدئين&#10;تفسير سورة الكهف"
                    placeholderTextColor="#8B9B97"
                    style={[s.input, { minHeight: 62, textAlignVertical: "top" }]}
                    multiline
                    textAlign="right"
                  />
                  <Pressable
                    disabled={saving || !newAllowedPhraseInput.trim()}
                    onPress={() => void handleAddAllowedPhrase()}
                    style={[s.addBtn, { backgroundColor: C.green }, (saving || !newAllowedPhraseInput.trim()) && { opacity: 0.55 }]}
                  >
                    <MaterialCommunityIcons name="plus-circle-outline" size={18} color={C.white} />
                    <Text style={s.addBtnText}>إضافة الجملة إلى المسموحات</Text>
                  </Pressable>

                  {(draft.videoPolicy.allowedPhrases || []).length === 0 ? (
                    <Text style={s.mutedNote}>لا توجد جمل أو عبارات مضافة في قائمة المسموحات حاليًا.</Text>
                  ) : (
                    (draft.videoPolicy.allowedPhrases || []).map((p) => (
                      <View
                        key={p}
                        style={[s.itemCard, { backgroundColor: "#F0FDF4", borderColor: "#BBF7D0", paddingVertical: 9 }]}
                      >
                        <View style={s.rowBetween}>
                          <Text style={[s.itemTitle, { color: C.greenDark }]}>{p}</Text>
                          <Pressable
                            disabled={saving}
                            onPress={() => void handleRemoveAllowedPhrase(p)}
                            style={[s.delBtn, { flex: 0, paddingHorizontal: 11, paddingVertical: 6 }]}
                          >
                            <MaterialCommunityIcons name="trash-can-outline" size={14} color={C.danger} />
                            <Text style={s.delBtnText}>حذف</Text>
                          </Pressable>
                        </View>
                      </View>
                    ))
                  )}
                </View>
              </>
            )}
          </>
        )}

        {/* TAB: VIDEO TYPES POLICY */}
        {tab === "policy" && (
          <>
            <Pressable
              onPress={() => setTab("blocklist")}
              style={[s.card, { backgroundColor: "#EAF4EE", borderColor: "#B7DEC9" }]}
            >
              <View style={s.rowBetween}>
                <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 8, flex: 1 }}>
                  <MaterialCommunityIcons name="shield-lock-outline" size={20} color={C.greenDark} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardTitle}>قائمة المنع والمسموحات (روابط · كلمات · جمل)</Text>
                    <Text style={s.mutedNote}>
                      اضغط هنا لإدارة الروابط والكلمات والجمل الممنوعة (
                      {(draft.videoPolicy.blockedUrls?.length || 0) + (draft.videoPolicy.blockedKeywords?.length || 0) + (draft.videoPolicy.blockedPhrases?.length || 0)}
                      ) والمسموحة (
                      {(draft.videoPolicy.allowedUrls?.length || 0) + (draft.videoPolicy.allowedKeywords?.length || 0) + (draft.videoPolicy.allowedPhrases?.length || 0)}
                      ).
                    </Text>
                  </View>
                </View>
                <MaterialCommunityIcons name="chevron-left" size={20} color={C.greenDark} />
              </View>
            </Pressable>

            <View style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.cardTitle}>التحكم في أنواع الفيديوهات</Text>
                <Switch
                  value={draft.videoPolicy.enabled}
                  onValueChange={(v) => updatePolicyDraft({ enabled: v })}
                  trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                  thumbColor={draft.videoPolicy.enabled ? C.green : "#F4F6F5"}
                />
              </View>
              <Text style={s.mutedNote}>
                تحكّم فيما يُسمح أو يُمنع تحميله فورًا على تطبيق الموبايل وبرنامج الكمبيوتر معًا. فلتر الحماية الشرعية يعمل تلقائيًا دائمًا ولا يمكن تعطيله.
              </Text>

              <Text style={s.fieldLabel}>طريقة التطبيق</Text>
              <View style={s.actionRow}>
                <Pressable
                  onPress={() => updatePolicyDraft({ mode: "blocklist" })}
                  style={[
                    s.editBtn,
                    draft.videoPolicy.mode === "blocklist" && { backgroundColor: C.green, borderColor: C.green },
                  ]}
                >
                  <Text
                    style={[
                      s.editBtnText,
                      draft.videoPolicy.mode === "blocklist" && { color: C.white },
                    ]}
                  >
                    منع الأنواع المغلقة فقط
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => updatePolicyDraft({ mode: "allowlist" })}
                  style={[
                    s.editBtn,
                    draft.videoPolicy.mode === "allowlist" && { backgroundColor: C.green, borderColor: C.green },
                  ]}
                >
                  <Text
                    style={[
                      s.editBtnText,
                      draft.videoPolicy.mode === "allowlist" && { color: C.white },
                    ]}
                  >
                    السماح فقط بالمفعّل
                  </Text>
                </Pressable>
              </View>

              <View style={s.rowBetween}>
                <Text style={s.switchLabel}>السماح بتحميل الفيديو (MP4)</Text>
                <Switch
                  value={draft.videoPolicy.allowVideo}
                  onValueChange={(v) => updatePolicyDraft({ allowVideo: v })}
                  trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                  thumbColor={draft.videoPolicy.allowVideo ? C.green : "#F4F6F5"}
                />
              </View>

              <View style={s.rowBetween}>
                <Text style={s.switchLabel}>السماح بتحميل الصوت (MP3)</Text>
                <Switch
                  value={draft.videoPolicy.allowAudio}
                  onValueChange={(v) => updatePolicyDraft({ allowAudio: v })}
                  trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                  thumbColor={draft.videoPolicy.allowAudio ? C.green : "#F4F6F5"}
                />
              </View>

              <Text style={s.fieldLabel}>أقصى مدة للفيديو بالدقائق (0 = بدون حد)</Text>
              <TextInput
                value={vpMaxDurText}
                onChangeText={setVpMaxDurText}
                keyboardType="number-pad"
                placeholder="0"
                style={s.input}
                textAlign="right"
              />
            </View>

            <View style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.cardTitle}>تصنيفات الفيديوهات</Text>
                <View style={{ flexDirection: "row-reverse", gap: 6 }}>
                  <Pressable onPress={() => setAllPolicyCategories(true)} style={[s.editBtn, { flex: 0, paddingHorizontal: 10 }]}>
                    <Text style={s.editBtnText}>سماح للكل</Text>
                  </Pressable>
                  <Pressable onPress={() => setAllPolicyCategories(false)} style={[s.delBtn, { flex: 0, paddingHorizontal: 10 }]}>
                    <Text style={s.delBtnText}>منع الكل</Text>
                  </Pressable>
                </View>
              </View>

              {VIDEO_CATEGORY_CATALOG.map((cat) => {
                const allowed = draft.videoPolicy.categories[cat.key] !== false;
                return (
                  <View key={cat.key} style={[s.itemCard, !allowed && { backgroundColor: "#FFF5F5", borderColor: "#FECACA" }]}>
                    <View style={s.rowBetween}>
                      <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 7, flex: 1 }}>
                        <MaterialCommunityIcons
                          name={cat.icon as never}
                          size={18}
                          color={allowed ? C.greenDark : C.danger}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={s.itemTitle}>{cat.label}</Text>
                          <Text style={s.itemSub}>{cat.description}</Text>
                        </View>
                      </View>
                      <View style={{ alignItems: "center", gap: 2 }}>
                        <Switch
                          value={allowed}
                          onValueChange={() => togglePolicyCategory(cat.key)}
                          trackColor={{ false: "#FCA5A5", true: "#86D2BE" }}
                          thumbColor={allowed ? C.green : C.danger}
                        />
                        <Text style={{ fontSize: 10, fontWeight: "800", color: allowed ? C.greenDark : C.danger }}>
                          {allowed ? "مسموح" : "ممنوع"}
                        </Text>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>

            <View style={s.card}>
              <Text style={s.cardTitle}>كلمات مفتاحية ورسالة المنع</Text>
              <Text style={s.fieldLabel}>كلمات ممنوعة إضافية (مفصولة بفاصلة أو سطر جديد)</Text>
              <TextInput
                value={vpBlockedText}
                onChangeText={setVpBlockedText}
                placeholder="مثال: مهرجانات، مقالب، مسلسل..."
                placeholderTextColor="#8B9B97"
                style={[s.input, { minHeight: 58, textAlignVertical: "top" }]}
                multiline
                textAlign="right"
              />
              <Text style={s.fieldLabel}>كلمات مسموحة مخصصة (اختياري)</Text>
              <TextInput
                value={vpAllowedText}
                onChangeText={setVpAllowedText}
                placeholder="مثال: قرآن، شرح، محاضرة، درس..."
                placeholderTextColor="#8B9B97"
                style={[s.input, { minHeight: 58, textAlignVertical: "top" }]}
                multiline
                textAlign="right"
              />
              <Text style={s.fieldLabel}>رسالة المنع التي تظهر للمستخدم</Text>
              <TextInput
                value={draft.videoPolicy.customBlockMessage}
                onChangeText={(v) => updatePolicyDraft({ customBlockMessage: v })}
                placeholder="تحميل هذا النوع من الفيديوهات غير مسموح به حاليًا..."
                placeholderTextColor="#8B9B97"
                style={s.input}
                textAlign="right"
              />

              <Pressable
                disabled={saving}
                onPress={() => void handleSaveVideoPolicy()}
                style={[s.addBtn, saving && { opacity: 0.6 }]}
              >
                <MaterialCommunityIcons name="shield-check-outline" size={19} color={C.white} />
                <Text style={s.addBtnText}>
                  {saving ? "جارٍ الحفظ والتطبيق..." : "حفظ سياسة الفيديوهات وتطبيقها فورًا"}
                </Text>
              </Pressable>
            </View>
          </>
        )}

        {/* TAB 1: ADS MANAGEMENT (Pending -> Approve & Publish -> Active/Disabled/Expired) */}
        {tab === "ads" && (
          <>
            <View style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.cardTitle}>معاينة الإعلانات الظاهرة للمستخدمين</Text>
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
                <Text style={s.mutedNote}>البانر الإعلاني متوقف حاليًا.</Text>
              )}
            </View>

            <Pressable onPress={openNewAd} style={s.addBtn}>
              <MaterialCommunityIcons name="plus-circle-outline" size={20} color={C.white} />
              <Text style={s.addBtnText}>إضافة إعلان جديد (بانتظار الاعتماد)</Text>
            </Pressable>

            {draft.ads.map((ad) => {
              const isPending = ad.approvalStatus === "pending";
              const expiryLabel = remainingAdTimeLabel(ad.expiresAt);
              const isExpired = expiryLabel === "منتهي الصلاحية";
              return (
                <View key={ad.id} style={[s.itemCard, isPending && { borderColor: "#FCD34D", backgroundColor: "#FFFDF5" }]}>
                  <View style={s.rowBetween}>
                    <View style={[s.colorDot, { backgroundColor: ad.accentColor }]} />
                    <Text style={s.itemTitle} numberOfLines={1}>{ad.title}</Text>
                    {!isPending && (
                      <Switch
                        value={ad.isActive}
                        onValueChange={() => void handleToggleAd(ad)}
                        trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                        thumbColor={ad.isActive ? C.green : "#F4F6F5"}
                      />
                    )}
                  </View>
                  {!!ad.subtitle && <Text style={s.itemSub}>{ad.subtitle}</Text>}
                  <View style={s.metaRow}>
                    <Text style={[s.metaChip, isPending ? { backgroundColor: C.warnBg, color: C.warnText } : { backgroundColor: C.mint, color: C.greenDark }]}>
                      {isPending ? "بانتظار الاعتماد (مخفي)" : ad.isActive ? "معتمد وظاهر" : "معطّل"}
                    </Text>
                    <Text style={[s.metaChip, isExpired && { backgroundColor: C.dangerBg, color: C.danger }]}>
                      {isPending ? `المدة: ${formatDurationDaysLabel(ad.durationDays)}` : expiryLabel}
                    </Text>
                    <Text style={s.metaChip}>{ad.clicks} نقرة</Text>
                  </View>

                  {isPending && (
                    <Pressable
                      disabled={saving}
                      onPress={() => void handleApprovePendingAd(ad)}
                      style={s.approvePublishBtn}
                    >
                      <MaterialCommunityIcons name="check-decagram" size={17} color={C.white} />
                      <Text style={s.approvePublishBtnText}>اعتماد ونشر للمستخدمين</Text>
                    </Pressable>
                  )}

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
                      <Text style={s.editBtnText}>تعديل</Text>
                    </Pressable>
                    <Pressable onPress={() => handleDeleteAd(ad.id)} style={s.delBtn}>
                      <MaterialCommunityIcons name="trash-can-outline" size={15} color={C.danger} />
                      <Text style={s.delBtnText}>حذف</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </>
        )}

        {/* TAB 2: BROADCASTS & SUPPORT INBOX */}
        {tab === "messages" && (
          <>
            {/* Send General Broadcast */}
            <View style={s.card}>
              <Text style={s.cardTitle}>إرسال رسالة عامة وإشعار لكل المستخدمين</Text>
              <TextInput
                value={bcTitle}
                onChangeText={setBcTitle}
                placeholder="عنوان الرسالة العامة..."
                placeholderTextColor="#8B9B97"
                style={s.input}
                textAlign="right"
              />
              <TextInput
                value={bcBody}
                onChangeText={setBcBody}
                placeholder="اكتب نص الرسالة التي ستظهر داخل التطبيق وتصل كإشعار..."
                placeholderTextColor="#8B9B97"
                style={[s.input, { minHeight: 72, textAlignVertical: "top" }]}
                multiline
                textAlign="right"
              />
              <Pressable
                onPress={() => void handleSendBroadcast()}
                disabled={sendingBc || (!bcTitle.trim() && !bcBody.trim())}
                style={[s.addBtn, (sendingBc || (!bcTitle.trim() && !bcBody.trim())) && { opacity: 0.6 }]}
              >
                <MaterialCommunityIcons name="bullhorn-variant-outline" size={18} color={C.white} />
                <Text style={s.addBtnText}>{sendingBc ? "جارٍ الإرسال..." : "إرسال للجميع الآن"}</Text>
              </Pressable>

              {broadcasts.length > 0 && (
                <View style={{ gap: 6, marginTop: 6 }}>
                  <Text style={s.fieldLabel}>الرسائل العامة السابقة ({broadcasts.length})</Text>
                  {broadcasts.slice(0, 5).map((b) => (
                    <View key={b.id} style={s.bcRow}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={s.itemTitle}>{b.title}</Text>
                        <Text style={s.itemSub}>{b.body}</Text>
                        <Text style={s.smallTime}>{formatShortDate(b.createdAt)}</Text>
                      </View>
                      <Pressable onPress={() => handleDeleteBroadcast(b.id)} hitSlop={8}>
                        <MaterialCommunityIcons name="trash-can-outline" size={18} color={C.danger} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Support Inbox Threads */}
            <View style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.cardTitle}>صندوق تواصل المستخدمين ({conversations.length})</Text>
                <Pressable onPress={() => void refreshAdminDashboard()} style={s.editBtn}>
                  <MaterialCommunityIcons name="refresh" size={15} color={C.greenDark} />
                  <Text style={s.editBtnText}>تحديث</Text>
                </Pressable>
              </View>

              {conversations.length === 0 ? (
                <Text style={s.mutedNote}>لا توجد محادثات من المستخدمين حاليًا.</Text>
              ) : (
                conversations.map((conv) => {
                  const isOpen = selectedDeviceId === conv.deviceId;
                  return (
                    <View key={conv.deviceId} style={[s.itemCard, isOpen && { borderColor: C.green, borderWidth: 1.5 }]}>
                      <Pressable onPress={() => handleOpenConversation(conv)} style={s.rowBetween}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={s.itemTitle}>جهاز #{conv.deviceId.slice(-6).toUpperCase()}</Text>
                          <Text style={s.itemSub} numberOfLines={1}>{conv.lastMessagePreview || "محادثة"}</Text>
                        </View>
                        {conv.unreadByAdmin > 0 && (
                          <View style={s.unreadBadge}>
                            <Text style={s.unreadBadgeText}>{conv.unreadByAdmin} جديد</Text>
                          </View>
                        )}
                      </Pressable>

                      {isOpen && activeConversation && (
                        <View style={s.threadWrap}>
                          {activeConversation.messages.slice(-15).map((m) => (
                            <View
                              key={m.id}
                              style={[s.chatBubble, m.sender === "admin" ? s.chatBubbleAdmin : s.chatBubbleUser]}
                            >
                              <Text style={s.chatSender}>{m.sender === "admin" ? "أنت (المسؤول)" : "المستخدم"}</Text>
                              <Text style={s.chatText}>{m.text}</Text>
                              <Text style={s.smallTime}>{formatShortDate(m.createdAt)}</Text>
                            </View>
                          ))}
                          <View style={s.replyRow}>
                            <TextInput
                              value={replyText}
                              onChangeText={setReplyText}
                              placeholder="اكتب ردك هنا ليصل لنفس الجهاز..."
                              placeholderTextColor="#8B9B97"
                              style={[s.input, { flex: 1 }]}
                              textAlign="right"
                            />
                            <Pressable
                              onPress={() => void handleSendReply()}
                              disabled={sendingReply || !replyText.trim()}
                              style={[s.replySendBtn, (!replyText.trim() || sendingReply) && { opacity: 0.55 }]}
                            >
                              <Text style={s.replySendText}>{sendingReply ? "..." : "رد"}</Text>
                            </Pressable>
                          </View>
                        </View>
                      )}
                    </View>
                  );
                })
              )}
            </View>
          </>
        )}

        {/* TAB 3: PENDING USER AD SUBMISSIONS */}
        {tab === "requests" && (
          <>
            <View style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.cardTitle}>طلبات الإعلانات الواردة ({pendingSubmissions.length})</Text>
                <Pressable onPress={() => void refreshAdminDashboard()} style={s.editBtn}>
                  <MaterialCommunityIcons name="refresh" size={15} color={C.greenDark} />
                  <Text style={s.editBtnText}>تحديث</Text>
                </Pressable>
              </View>
              <Text style={s.mutedNote}>
                الطلبات المرسلة من المستخدمين لا تظهر إلا بعد الضغط على «اعتماد ونشر».
              </Text>
            </View>

            {pendingSubmissions.length === 0 ? (
              <View style={s.itemCard}>
                <Text style={s.mutedNote}>لا توجد طلبات إعلانات جديدة حاليًا ✓</Text>
              </View>
            ) : (
              pendingSubmissions.map((sub) => {
                const previewImg = sub.banners[0] || "";
                const waDigits = sub.contactPhone ? normalizeWhatsAppDigits(sub.contactPhone) : "";
                return (
                  <View key={sub.id} style={s.itemCard}>
                    <View style={s.rowBetween}>
                      <View style={[s.colorDot, { backgroundColor: sub.accentColor }]} />
                      <Text style={s.itemTitle} numberOfLines={1}>{sub.title}</Text>
                      <Text style={[s.metaChip, { backgroundColor: C.warnBg, color: C.warnText }]}>
                        {adContentTypeLabel(sub.adType)}
                      </Text>
                    </View>
                    {!!previewImg && <Image source={{ uri: previewImg }} style={s.subPreviewImg} contentFit="cover" />}
                    {!!sub.subtitle && <Text style={s.itemSub}>{sub.subtitle}</Text>}
                    <View style={s.metaRow}>
                      <Text style={s.metaChip}>رقم: {sub.id}</Text>
                      <Text style={s.metaChip}>المدة: {formatDurationDaysLabel(sub.requestedDays)}</Text>
                      {!!sub.advertiserName && <Text style={s.metaChip}>المعلن: {sub.advertiserName}</Text>}
                    </View>
                    <View style={s.actionRow}>
                      <Pressable onPress={() => openApproveSubmissionModal(sub)} style={s.approvePublishBtnSmall}>
                        <MaterialCommunityIcons name="check-decagram" size={15} color={C.white} />
                        <Text style={s.approvePublishBtnText}>اعتماد ونشر</Text>
                      </Pressable>
                      {!!waDigits && (
                        <Pressable
                          onPress={() => {
                            const msg = encodeURIComponent(`مرحبًا، بخصوص طلب الإعلان (${sub.id}): ${sub.title}`);
                            void Linking.openURL(`https://wa.me/${waDigits}?text=${msg}`).catch(() => undefined);
                          }}
                          style={s.editBtn}
                        >
                          <MaterialCommunityIcons name="whatsapp" size={15} color="#15803D" />
                          <Text style={[s.editBtnText, { color: "#15803D" }]}>واتساب</Text>
                        </Pressable>
                      )}
                      <Pressable onPress={() => handleDeleteSubmission(sub.id)} style={s.delBtn}>
                        <MaterialCommunityIcons name="trash-can-outline" size={15} color={C.danger} />
                        <Text style={s.delBtnText}>حذف</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </>
        )}

        {/* TAB 4: CUSTOM ITEMS */}
        {tab === "items" && (
          <>
            <Pressable onPress={openNewItem} style={s.addBtn}>
              <MaterialCommunityIcons name="plus-circle-outline" size={20} color={C.white} />
              <Text style={s.addBtnText}>إضافة زر أو عرض مخصص للواجهة</Text>
            </Pressable>
            {draft.customItems.length === 0 ? (
              <View style={s.card}>
                <Text style={s.mutedNote}>لا توجد أزرار مخصصة حاليًا.</Text>
              </View>
            ) : (
              draft.customItems.map((item) => (
                <View key={item.id} style={s.itemCard}>
                  <View style={s.rowBetween}>
                    <MaterialCommunityIcons name={(item.icon || "star-outline") as never} size={20} color={C.greenDark} />
                    <Text style={s.itemTitle} numberOfLines={1}>{item.title}</Text>
                    <Switch
                      value={item.isActive}
                      onValueChange={() => void toggleItemActive(item.id)}
                      trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                      thumbColor={item.isActive ? C.green : "#F4F6F5"}
                    />
                  </View>
                  {!!item.subtitle && <Text style={s.itemSub}>{item.subtitle}</Text>}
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

        {/* TAB 5: APP SETTINGS */}
        {tab === "app" && (
          <>
            <View style={s.card}>
              <Text style={s.cardTitle}>نصوص الواجهة</Text>
              <Text style={s.fieldLabel}>اسم التطبيق</Text>
              <TextInput value={draft.brandName} onChangeText={(v) => setDraft({ ...draft, brandName: v })} style={s.input} textAlign="right" />
              <Text style={s.fieldLabel}>الوصف المختصر</Text>
              <TextInput value={draft.brandCaption} onChangeText={(v) => setDraft({ ...draft, brandCaption: v })} style={s.input} textAlign="right" />
              <Text style={s.fieldLabel}>العنوان الرئيسي</Text>
              <TextInput value={draft.heroTitle} onChangeText={(v) => setDraft({ ...draft, heroTitle: v })} style={s.input} textAlign="right" />
              <Text style={s.fieldLabel}>شريط التنبيه العلوي</Text>
              <View style={s.rowBetween}>
                <Text style={s.switchLabel}>إظهار التنبيه</Text>
                <Switch
                  value={draft.noticeEnabled}
                  onValueChange={(v) => setDraft({ ...draft, noticeEnabled: v })}
                  trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                  thumbColor={draft.noticeEnabled ? C.green : "#F4F6F5"}
                />
              </View>
              <TextInput value={draft.noticeText} onChangeText={(v) => setDraft({ ...draft, noticeText: v })} placeholder="نص التنبيه..." style={s.input} textAlign="right" />
              <Pressable disabled={saving} onPress={() => void persistConfig(draft, "تم حفظ إعدادات الواجهة")} style={s.addBtn}>
                <Text style={s.addBtnText}>{saving ? "جارٍ الحفظ..." : "حفظ كل تعديلات البرنامج"}</Text>
              </Pressable>
            </View>

            <View style={s.card}>
              <Text style={s.cardTitle}>التحكم بالمنصات المدعومة</Text>
              {PLATFORM_KEYS.map((key) => (
                <View key={key} style={s.rowBetween}>
                  <Text style={s.switchLabel}>{key}</Text>
                  <Switch
                    value={draft.enabledPlatforms[key] !== false}
                    onValueChange={() => void togglePlatform(key)}
                    trackColor={{ false: "#D2DDD7", true: "#86D2BE" }}
                    thumbColor={draft.enabledPlatforms[key] !== false ? C.green : "#F4F6F5"}
                  />
                </View>
              ))}
            </View>

            <View style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.switchLabel}>حالة الاتصال بالسيرفر</Text>
                <Text style={s.metaChip}>{syncStatus === "online" ? "متصل ✓" : syncStatus === "offline" ? "غير متصل" : "—"}</Text>
              </View>
              <Pressable
                onPress={() => {
                  const url = `${getControlApiBaseUrl()}/admin`;
                  void WebBrowser.openBrowserAsync(url).catch(() => void Linking.openURL(url).catch(() => undefined));
                }}
                style={s.editBtn}
              >
                <MaterialCommunityIcons name="web" size={16} color={C.greenDark} />
                <Text style={s.editBtnText}>فتح لوحة التحكم عبر الويب</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  Alert.alert("استعادة الافتراضي", "استعادة الإعدادات الافتراضية؟", [
                    { text: "إلغاء", style: "cancel" },
                    {
                      text: "استعادة",
                      style: "destructive",
                      onPress: () => {
                        void resetAdminControlConfig().then((res) => {
                          if (res.unauthorized) {
                            handleUnauthorized();
                            return;
                          }
                          setDraft(res.config);
                          setStatusMsg("تمت استعادة الإعدادات الافتراضية ✓");
                        });
                      },
                    },
                  ]);
                }}
                style={s.delBtn}
              >
                <Text style={s.delBtnText}>استعادة الإعدادات الافتراضية</Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>

      {/* AD EDITOR MODAL */}
      <Modal visible={adModalOpen} transparent animationType="slide" onRequestClose={() => setAdModalOpen(false)}>
        <View style={s.modalBackdrop}>
          <ScrollView contentContainerStyle={s.modalScroll} keyboardShouldPersistTaps="handled">
            <View style={s.modalCard}>
              <Text style={s.modalTitle}>
                {approvingSubId ? "مراجعة واعتماد طلب إعلان" : editingAdId ? "تعديل الإعلان" : "إضافة إعلان جديد"}
              </Text>

              <Text style={s.fieldLabel}>نوع الإعلان</Text>
              <View style={s.chipsRow}>
                {AD_CONTENT_TYPES.map((t) => (
                  <Pressable key={t.value} onPress={() => setAdType(t.value)} style={[s.choiceChip, adType === t.value && s.choiceChipActive]}>
                    <Text style={[s.choiceChipText, adType === t.value && s.choiceChipTextActive]}>{t.label}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={s.fieldLabel}>عنوان الإعلان *</Text>
              <TextInput value={adTitle} onChangeText={setAdTitle} placeholder="عنوان واضح ومختصر" style={s.input} textAlign="right" />

              <Text style={s.fieldLabel}>النص المختصر بالواجهة</Text>
              <TextInput value={adSubtitle} onChangeText={setAdSubtitle} placeholder="وصف مختصر يظهر بالبانر" style={s.input} textAlign="right" />

              <Text style={s.fieldLabel}>النص الكامل في صفحة الإعلان</Text>
              <TextInput
                value={adFullDescription}
                onChangeText={setAdFullDescription}
                placeholder="تفاصيل العرض كاملة..."
                style={[s.input, { minHeight: 68, textAlignVertical: "top" }]}
                multiline
                textAlign="right"
              />

              <Text style={s.fieldLabel}>رابط الإعلان (اختياري)</Text>
              <TextInput value={adTargetUrl} onChangeText={setAdTargetUrl} placeholder="https://..." style={[s.input, { textAlign: "left" }]} autoCapitalize="none" />

              <Text style={s.fieldLabel}>واتساب التواصل</Text>
              <TextInput value={adContactPhone} onChangeText={setAdContactPhone} placeholder="00201005352684" style={[s.input, { textAlign: "left" }]} />

              <Text style={s.fieldLabel}>مدة العرض بالأيام</Text>
              <View style={s.chipsRow}>
                {AD_DURATION_PRESETS.map((p) => {
                  const selected = !adPermanent && !adUseCustomDays && adDurationDays === p.days;
                  return (
                    <Pressable
                      key={p.days}
                      onPress={() => {
                        setAdPermanent(false);
                        setAdUseCustomDays(false);
                        setAdDurationDays(p.days);
                      }}
                      style={[s.choiceChip, selected && s.choiceChipActive]}
                    >
                      <Text style={[s.choiceChipText, selected && s.choiceChipTextActive]}>{p.label}</Text>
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
                  <Text style={[s.choiceChipText, !adPermanent && adUseCustomDays && s.choiceChipTextActive]}>مخصص</Text>
                </Pressable>
                <Pressable
                  onPress={() => setAdPermanent(true)}
                  style={[s.choiceChip, adPermanent && s.choiceChipActive]}
                >
                  <Text style={[s.choiceChipText, adPermanent && s.choiceChipTextActive]}>دائم</Text>
                </Pressable>
              </View>
              {!adPermanent && adUseCustomDays && (
                <TextInput
                  value={adCustomDays}
                  onChangeText={setAdCustomDays}
                  placeholder="عدد الأيام (1 إلى 365)"
                  keyboardType="numeric"
                  style={s.input}
                  textAlign="right"
                />
              )}

              <Text style={s.fieldLabel}>صور البنر أو الفيديو (حتى 20 ميجابايت)</Text>
              <View style={s.actionRow}>
                <Pressable onPress={() => void pickBannerImageFromDevice()} disabled={uploadingMedia} style={s.editBtn}>
                  <MaterialCommunityIcons name="image-plus" size={16} color={C.greenDark} />
                  <Text style={s.editBtnText}>رفع صورة</Text>
                </Pressable>
                <Pressable onPress={() => void pickFlashMediaFromDevice()} disabled={uploadingMedia} style={s.editBtn}>
                  <MaterialCommunityIcons name="video-plus-outline" size={16} color={C.greenDark} />
                  <Text style={s.editBtnText}>رفع فيديو/فلاش</Text>
                </Pressable>
              </View>
              {!!mediaUploadNote && <Text style={s.mutedNote}>{mediaUploadNote}</Text>}

              <View style={s.replyRow}>
                <TextInput
                  value={adBannerDraftUrl}
                  onChangeText={setAdBannerDraftUrl}
                  placeholder="أو الصق رابط صورة https://..."
                  style={[s.input, { flex: 1, textAlign: "left" }]}
                  autoCapitalize="none"
                />
                <Pressable onPress={addBannerUrlToList} style={s.replySendBtn}>
                  <Text style={s.replySendText}>إضافة</Text>
                </Pressable>
              </View>
              {adBanners.length > 0 && (
                <Text style={s.mutedNote}>عدد صور البنر المرفقة: {adBanners.length}</Text>
              )}
              {!!adFlashMediaUrl && (
                <Text style={s.mutedNote} numberOfLines={1}>فيديو/فلاش مرفق ✓</Text>
              )}

              <Text style={s.fieldLabel}>لون البطاقة ونمط الفلاش</Text>
              <View style={s.chipsRow}>
                {AD_ACCENT_COLORS.map((c) => (
                  <Pressable
                    key={c.value}
                    onPress={() => setAdAccent(c.value)}
                    style={[s.colorSwatch, { backgroundColor: c.value }, adAccent === c.value && s.colorSwatchActive]}
                  />
                ))}
              </View>
              <View style={s.chipsRow}>
                {AD_FLASH_STYLES.map((st) => (
                  <Pressable key={st.value} onPress={() => setAdFlashStyle(st.value)} style={[s.choiceChip, adFlashStyle === st.value && s.choiceChipActive]}>
                    <Text style={[s.choiceChipText, adFlashStyle === st.value && s.choiceChipTextActive]}>{st.label}</Text>
                  </Pressable>
                ))}
              </View>

              <View style={s.modalActions}>
                <Pressable onPress={() => setAdModalOpen(false)} style={s.cancelModalBtn}>
                  <Text style={s.cancelModalText}>إلغاء</Text>
                </Pressable>
                <Pressable disabled={saving || uploadingMedia} onPress={() => void saveAdModal()} style={s.saveModalBtn}>
                  <Text style={s.saveModalText}>
                    {approvingSubId ? "اعتماد ونشر" : editingAdId ? "حفظ التعديل" : "حفظ بانتظار الاعتماد"}
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* CUSTOM ITEM MODAL */}
      <Modal visible={itemModalOpen} transparent animationType="fade" onRequestClose={() => setItemModalOpen(false)}>
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>{editingItemId ? "تعديل العنصر" : "إضافة زر مخصص"}</Text>
            <TextInput value={itemTitle} onChangeText={setItemTitle} placeholder="العنوان" style={s.input} textAlign="right" />
            <TextInput value={itemSubtitle} onChangeText={setItemSubtitle} placeholder="وصف مختصر" style={s.input} textAlign="right" />
            <TextInput value={itemUrl} onChangeText={setItemUrl} placeholder="https://..." style={[s.input, { textAlign: "left" }]} autoCapitalize="none" />
            <View style={s.chipsRow}>
              {SHORTCUT_ICONS.map((ic) => (
                <Pressable key={ic.value} onPress={() => setItemIcon(ic.value)} style={[s.choiceChip, itemIcon === ic.value && s.choiceChipActive]}>
                  <Text style={[s.choiceChipText, itemIcon === ic.value && s.choiceChipTextActive]}>{ic.label}</Text>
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
  topBar: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 9, backgroundColor: C.white, borderBottomWidth: 1, borderBottomColor: C.line, gap: 6 },
  backBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: C.mint, borderRadius: 11, paddingHorizontal: 9, paddingVertical: 6 },
  backText: { color: C.greenDark, fontSize: 11, fontWeight: "800" },
  otaTopBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: C.greenDark, borderRadius: 11, paddingHorizontal: 9, paddingVertical: 6 },
  otaTopBtnText: { color: C.white, fontSize: 11, fontWeight: "800" },
  logoutTopBtn: { backgroundColor: C.dangerBg, borderRadius: 11, paddingHorizontal: 8, paddingVertical: 6, justifyContent: "center" },
  topTitleBox: { flex: 1, paddingHorizontal: 4 },
  topTitle: { color: C.ink, fontSize: 15, fontWeight: "800", textAlign: "right" },
  topSub: { color: C.muted, fontSize: 10, textAlign: "right" },

  statsGrid: { flexDirection: "row-reverse", gap: 5, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 },
  statBox: { flex: 1, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingVertical: 7, paddingHorizontal: 4, alignItems: "center" },
  statVal: { color: C.ink, fontSize: 15, fontWeight: "900" },
  statLbl: { color: C.muted, fontSize: 9, fontWeight: "700", textAlign: "center" },

  tabsWrap: { flexShrink: 0, backgroundColor: C.white, borderBottomWidth: 1, borderBottomColor: C.line },
  tabsScroll: { flexGrow: 0, flexShrink: 0 },
  tabsRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  tabBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, backgroundColor: "#EAF4EE", borderWidth: 1, borderColor: "#CFE5D8" },
  tabBtnActive: { backgroundColor: C.green, borderColor: C.green },
  tabText: { color: C.greenDark, fontSize: 13, lineHeight: 20, fontWeight: "800", includeFontPadding: false, textAlignVertical: "center" },
  tabTextActive: { color: C.white },

  statusPill: { flexDirection: "row-reverse", alignItems: "center", gap: 6, marginHorizontal: 12, marginTop: 8, backgroundColor: C.mint, borderRadius: 11, paddingHorizontal: 10, paddingVertical: 7 },
  statusPillWarning: { backgroundColor: C.warnBg, borderWidth: 1, borderColor: "#FCD34D" },
  statusPillText: { flex: 1, color: C.greenDark, fontSize: 11, fontWeight: "700", textAlign: "right" },
  statusPillTextWarning: { color: C.warnText },

  page: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 30, gap: 10 },
  card: { backgroundColor: C.white, borderRadius: 15, borderWidth: 1, borderColor: C.line, padding: 12, gap: 9 },
  itemCard: { backgroundColor: C.white, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 12, gap: 8 },
  cardTitle: { color: C.ink, fontSize: 13.5, fontWeight: "800", textAlign: "right" },
  rowBetween: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 8 },
  mutedNote: { color: C.muted, fontSize: 11.5, textAlign: "right", lineHeight: 17 },
  colorDot: { width: 12, height: 12, borderRadius: 6 },
  itemTitle: { flex: 1, color: C.ink, fontSize: 13.5, fontWeight: "800", textAlign: "right" },
  itemSub: { color: C.muted, fontSize: 11.5, textAlign: "right", lineHeight: 17 },
  metaRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
  metaChip: { backgroundColor: "#F1F5F3", color: C.ink, fontSize: 10.5, fontWeight: "700", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: "hidden" },

  addBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 7, backgroundColor: C.greenDark, borderRadius: 13, paddingVertical: 11 },
  addBtnText: { color: C.white, fontSize: 13, fontWeight: "800" },
  approvePublishBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: "#15803D", borderRadius: 11, paddingVertical: 9 },
  approvePublishBtnSmall: { flex: 1.3, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: "#15803D", borderRadius: 10, paddingVertical: 8 },
  approvePublishBtnText: { color: C.white, fontSize: 12, fontWeight: "800" },

  actionRow: { flexDirection: "row-reverse", gap: 7 },
  previewBtn: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: "#EEF3F0", borderRadius: 10, paddingVertical: 7 },
  previewBtnText: { color: C.ink, fontSize: 11.5, fontWeight: "800" },
  editBtn: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: C.mint, borderRadius: 10, paddingVertical: 7 },
  editBtnText: { color: C.greenDark, fontSize: 11.5, fontWeight: "800" },
  delBtn: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: C.dangerBg, borderRadius: 10, paddingVertical: 7 },
  delBtnText: { color: C.danger, fontSize: 11.5, fontWeight: "800" },

  fieldLabel: { color: C.ink, fontSize: 11.5, fontWeight: "800", textAlign: "right" },
  switchLabel: { color: C.ink, fontSize: 12.5, fontWeight: "700", textAlign: "right" },
  input: { backgroundColor: "#F6F9F7", borderWidth: 1, borderColor: C.line, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 9, fontSize: 13, color: C.ink },

  bcRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, backgroundColor: "#FFFBEB", borderWidth: 1, borderColor: "#FCD34D", borderRadius: 11, padding: 9 },
  smallTime: { color: C.muted, fontSize: 9.5, textAlign: "left" },
  unreadBadge: { backgroundColor: C.danger, borderRadius: 9, paddingHorizontal: 8, paddingVertical: 3 },
  unreadBadgeText: { color: C.white, fontSize: 10, fontWeight: "800" },
  threadWrap: { borderTopWidth: 1, borderTopColor: C.line, paddingTop: 9, gap: 7 },
  chatBubble: { borderRadius: 11, padding: 9, gap: 2, maxWidth: "92%" },
  chatBubbleUser: { alignSelf: "flex-end", backgroundColor: "#F1F5F3" },
  chatBubbleAdmin: { alignSelf: "flex-start", backgroundColor: "#ECFDF5", borderWidth: 1, borderColor: "#86EFAC" },
  chatSender: { color: C.muted, fontSize: 10, fontWeight: "800", textAlign: "right" },
  chatText: { color: C.ink, fontSize: 12.5, textAlign: "right", lineHeight: 18 },
  replyRow: { flexDirection: "row-reverse", gap: 7, alignItems: "center" },
  replySendBtn: { backgroundColor: C.green, borderRadius: 11, paddingHorizontal: 14, paddingVertical: 10 },
  replySendText: { color: C.white, fontSize: 12.5, fontWeight: "800" },
  subPreviewImg: { width: "100%", height: 110, borderRadius: 10, backgroundColor: "#E5EBE7" },

  modalBackdrop: { flex: 1, backgroundColor: "rgba(10, 26, 23, 0.56)", justifyContent: "center", padding: 14 },
  modalScroll: { flexGrow: 1, justifyContent: "center" },
  modalCard: { backgroundColor: C.white, borderRadius: 18, padding: 16, gap: 9 },
  modalTitle: { color: C.ink, fontSize: 16, fontWeight: "800", textAlign: "right" },
  chipsRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
  choiceChip: { backgroundColor: "#F1F5F3", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: C.line },
  choiceChipActive: { backgroundColor: C.green, borderColor: C.green },
  choiceChipText: { color: C.ink, fontSize: 11, fontWeight: "800" },
  choiceChipTextActive: { color: C.white },
  colorSwatch: { width: 28, height: 28, borderRadius: 14 },
  colorSwatchActive: { borderWidth: 3, borderColor: "#111827" },
  modalActions: { flexDirection: "row-reverse", gap: 8, marginTop: 6 },
  cancelModalBtn: { flex: 1, backgroundColor: "#EDF2EF", borderRadius: 12, paddingVertical: 11, alignItems: "center" },
  cancelModalText: { color: C.ink, fontSize: 13, fontWeight: "800" },
  modeBtn: { backgroundColor: "#F1F5F3", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" },
  modeBtnActive: { backgroundColor: C.green, borderColor: C.green },
  modeBtnText: { color: C.ink, fontSize: 11.5, fontWeight: "800", textAlign: "center" },
  modeBtnTextActive: { color: C.white },
  saveModalBtn: { flex: 1.5, backgroundColor: C.greenDark, borderRadius: 12, paddingVertical: 11, alignItems: "center" },
  saveModalText: { color: C.white, fontSize: 13, fontWeight: "800" },
});
