import { useEffect, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { AdBanner } from "@/components/ad-banner";
import { ScreenContainer } from "@/components/screen-container";
import {
  changeAdminPin,
  getCachedAppControlConfig,
  loadAppControlConfig,
  resetAdminControlConfig,
  saveAdminControlConfig,
  subscribeAppControlConfig,
} from "@/lib/app-control";
import {
  AD_ACCENT_COLORS,
  type AdBannerItem,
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

type AdminTab = "ads" | "items" | "app" | "security";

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
  const [tab, setTab] = useState<AdminTab>("ads");
  const [draft, setDraft] = useState<AppControlConfig>(getCachedAppControlConfig);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  // Ad Editor Modal State
  const [adModalOpen, setAdModalOpen] = useState(false);
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [adTitle, setAdTitle] = useState("");
  const [adSubtitle, setAdSubtitle] = useState("");
  const [adCta, setAdCta] = useState("");
  const [adTargetUrl, setAdTargetUrl] = useState("");
  const [adImageUrl, setAdImageUrl] = useState("");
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

  useEffect(() => {
    const unsub = subscribeAppControlConfig((cfg) => setDraft(cfg));
    void loadAppControlConfig();
    return unsub;
  }, []);

  const persistConfig = async (next: AppControlConfig, message = "تم حفظ التغييرات") => {
    setSaving(true);
    setStatusMsg("");
    try {
      const res = await saveAdminControlConfig(next);
      setDraft(res.config);
      setStatusMsg(
        res.syncedRemote
          ? `${message} ونشرها عبر الخادم للجميع ✓`
          : `${message} على هذا الجهاز ✓`,
      );
    } catch {
      setStatusMsg("تعذّر حفظ التعديلات.");
    } finally {
      setSaving(false);
    }
  };

  const openNewAd = () => {
    setEditingAdId(null);
    setAdTitle("");
    setAdSubtitle("");
    setAdCta("افتح العرض");
    setAdTargetUrl("");
    setAdImageUrl("");
    setAdBadge("إعلان");
    setAdAccent(AD_ACCENT_COLORS[0].value);
    setAdPlacement("top");
    setAdModalOpen(true);
  };

  const openEditAd = (ad: AdBannerItem) => {
    setEditingAdId(ad.id);
    setAdTitle(ad.title);
    setAdSubtitle(ad.subtitle);
    setAdCta(ad.ctaText);
    setAdTargetUrl(ad.targetUrl);
    setAdImageUrl(ad.imageUrl);
    setAdBadge(ad.badgeText);
    setAdAccent(ad.accentColor);
    setAdPlacement(ad.placement);
    setAdModalOpen(true);
  };

  const saveAdModal = async () => {
    const title = adTitle.trim();
    if (!title) {
      Alert.alert("تنبيه", "أدخل عنوان الإعلان أولًا.");
      return;
    }
    const existing = draft.ads.find((a) => a.id === editingAdId);
    const nextAd: AdBannerItem = {
      id: editingAdId || `ad-${Date.now().toString(36)}`,
      title,
      subtitle: adSubtitle.trim(),
      ctaText: adCta.trim() || "تفاصيل",
      targetUrl: adTargetUrl.trim(),
      imageUrl: adImageUrl.trim(),
      badgeText: adBadge.trim() || "إعلان",
      accentColor: adAccent,
      placement: adPlacement,
      isActive: existing ? existing.isActive : true,
      clicks: existing ? existing.clicks : 0,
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
    <ScreenContainer edges={["top", "left", "right"]} style={{ backgroundColor: C.paper }}>
      {/* Top Bar */}
      <View style={s.topBar}>
        <Pressable onPress={() => router.back()} style={s.backBtn}>
          <MaterialCommunityIcons name="arrow-right" size={20} color={C.ink} />
          <Text style={s.backText}>رجوع للتطبيق</Text>
        </Pressable>
        <View style={s.topTitleBox}>
          <Text style={s.topTitle}>لوحة تحكم المسؤول</Text>
          <Text style={s.topSub}>إدارة كاملة للإعلانات والواجهة والمنصات</Text>
        </View>
      </View>

      {/* Admin Navigation Tabs */}
      <View style={s.tabsRow}>
        {[
          { key: "ads", label: "الإعلانات", icon: "bullhorn-outline" },
          { key: "items", label: "الإضافات", icon: "view-grid-plus-outline" },
          { key: "app", label: "البرنامج", icon: "tune-variant" },
          { key: "security", label: "الأمان", icon: "shield-key-outline" },
        ].map((item) => {
          const active = tab === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => setTab(item.key as AdminTab)}
              style={[s.tabBtn, active && s.tabBtnActive]}
            >
              <MaterialCommunityIcons name={item.icon as never} size={16} color={active ? C.white : C.greenDark} />
              <Text style={[s.tabText, active && s.tabTextActive]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {!!statusMsg && (
        <View style={s.statusPill}>
          <MaterialCommunityIcons name="check-circle" size={16} color={C.greenDark} />
          <Text style={s.statusPillText}>{statusMsg}</Text>
        </View>
      )}

      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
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

            {draft.ads.map((ad) => (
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
                  <Text style={s.metaChip}>{ad.clicks} نقرة</Text>
                  {!!ad.targetUrl && <Text style={s.metaChip} numberOfLines={1}>{ad.targetUrl}</Text>}
                </View>
                <View style={s.actionRow}>
                  <Pressable onPress={() => openEditAd(ad)} style={s.editBtn}>
                    <MaterialCommunityIcons name="pencil-outline" size={15} color={C.greenDark} />
                    <Text style={s.editBtnText}>تعديل</Text>
                  </Pressable>
                  <Pressable onPress={() => deleteAd(ad.id)} style={s.delBtn}>
                    <MaterialCommunityIcons name="trash-can-outline" size={15} color={C.danger} />
                    <Text style={s.delBtnText}>إزالة</Text>
                  </Pressable>
                </View>
              </View>
            ))}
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
          <ScrollView contentContainerStyle={s.modalScroll}>
            <View style={s.modalCard}>
              <Text style={s.modalTitle}>{editingAdId ? "تعديل الإعلان" : "إضافة إعلان جديد"}</Text>
              <Text style={s.label}>عنوان الإعلان *</Text>
              <TextInput value={adTitle} onChangeText={setAdTitle} placeholder="مثال: خصم 50% على..." style={s.input} textAlign="right" />
              <Text style={s.label}>الوصف القصير</Text>
              <TextInput value={adSubtitle} onChangeText={setAdSubtitle} placeholder="سطر تعريفي سريع..." style={s.input} textAlign="right" />
              <Text style={s.label}>نص الزر</Text>
              <TextInput value={adCta} onChangeText={setAdCta} placeholder="اشترك الآن / تواصل" style={s.input} textAlign="right" />
              <Text style={s.label}>رابط التوجيه عند الضغط (https://...)</Text>
              <TextInput value={adTargetUrl} onChangeText={setAdTargetUrl} placeholder="https://..." autoCapitalize="none" style={s.input} textAlign="left" />
              <Text style={s.label}>رابط صورة البانر (اختياري)</Text>
              <TextInput value={adImageUrl} onChangeText={setAdImageUrl} placeholder="https://..." autoCapitalize="none" style={s.input} textAlign="left" />
              <Text style={s.label}>الشارة</Text>
              <TextInput value={adBadge} onChangeText={setAdBadge} placeholder="إعلان" style={s.input} textAlign="right" />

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

              <Text style={s.label}>لون البانر</Text>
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

              <View style={s.modalActions}>
                <Pressable onPress={() => setAdModalOpen(false)} style={s.cancelModalBtn}>
                  <Text style={s.cancelModalText}>إلغاء</Text>
                </Pressable>
                <Pressable onPress={() => void saveAdModal()} style={s.saveModalBtn}>
                  <Text style={s.saveModalText}>حفظ الإعلان</Text>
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
    </ScreenContainer>
  );
}

const s = StyleSheet.create({
  topBar: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingTop: 8, paddingBottom: 10, backgroundColor: C.white, borderBottomWidth: 1, borderBottomColor: C.line },
  backBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: C.mint, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  backText: { color: C.greenDark, fontSize: 11, fontWeight: "800" },
  topTitleBox: { flex: 1, paddingHorizontal: 8 },
  topTitle: { color: C.ink, fontSize: 16, fontWeight: "800", textAlign: "right" },
  topSub: { color: C.muted, fontSize: 10, textAlign: "right" },

  tabsRow: { flexDirection: "row-reverse", gap: 6, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: C.white, borderBottomWidth: 1, borderBottomColor: C.line },
  tabBtn: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 4, paddingVertical: 7, borderRadius: 11, backgroundColor: "#F2F7F4" },
  tabBtnActive: { backgroundColor: C.green },
  tabText: { color: C.greenDark, fontSize: 11, fontWeight: "800" },
  tabTextActive: { color: C.white },

  statusPill: { flexDirection: "row-reverse", alignItems: "center", gap: 6, marginHorizontal: 14, marginTop: 8, backgroundColor: C.mint, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 7 },
  statusPillText: { flex: 1, color: C.greenDark, fontSize: 11, fontWeight: "700", textAlign: "right" },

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
  editBtn: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: C.mint, borderRadius: 10, paddingVertical: 8 },
  editBtnText: { color: C.greenDark, fontSize: 12, fontWeight: "800" },
  delBtn: { flex: 1, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: C.dangerBg, borderRadius: 10, paddingVertical: 8 },
  delBtnFull: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: C.dangerBg, borderRadius: 12, paddingVertical: 11 },
  delBtnText: { color: C.danger, fontSize: 12, fontWeight: "800" },

  label: { color: C.ink, fontSize: 11, fontWeight: "700", textAlign: "right", marginTop: 2 },
  input: { borderWidth: 1, borderColor: "#CEDAD3", borderRadius: 11, paddingHorizontal: 11, paddingVertical: 8, fontSize: 13, color: C.ink, backgroundColor: "#FAFBFB" },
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
