import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { AdBanner } from "@/components/ad-banner";
import {
  fetchBroadcasts,
  fetchDeviceConversation,
  fetchRemoteAppControlConfig,
  getCachedAdminSession,
  getCachedAppControlConfig,
  loadAppControlConfig,
  loadStoredAdminSession,
  loginAsAdmin,
  logoutAdmin,
  markDeviceMessagesRead,
  sendDeviceMessage,
  subscribeAdminSession,
  subscribeAppControlConfig,
  trackAdClick,
  verifyAdminSessionWithServer,
  type AdminSession,
} from "@/lib/app-control";
import {
  getOrCreateDeviceId,
  notifyForNewAdminReplies,
  notifyForNewBroadcasts,
  registerAnonymousDevice,
} from "@/lib/device-identity";
import type { AppControlConfig, BroadcastMessage, DeviceConversation } from "@/shared/app-control";

const C = {
  ink: "#152F35",
  muted: "#6F8180",
  paper: "#F4F6F4",
  white: "#FFFFFF",
  line: "#E1E9E4",
  green: "#15866D",
  greenDark: "#0F5C4E",
  mint: "#E6F4EE",
  warnBg: "#FEF3C7",
  warnBorder: "#FCD34D",
  warnText: "#92400E",
  danger: "#B42318",
  dangerBg: "#FEECEB",
};

function formatShortTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return d.toLocaleString("ar-EG", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return d.toISOString().slice(0, 16).replace("T", " ");
  }
}

export default function CommunityTabScreen() {
  const router = useRouter();
  const [config, setConfig] = useState<AppControlConfig>(getCachedAppControlConfig);
  const [adminSession, setAdminSession] = useState<AdminSession | null>(getCachedAdminSession);
  const [adminVerified, setAdminVerified] = useState(false);

  const [deviceId, setDeviceId] = useState("");
  const [broadcasts, setBroadcasts] = useState<BroadcastMessage[]>([]);
  const [conversation, setConversation] = useState<DeviceConversation | null>(null);
  const [msgText, setMsgText] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);
  const [msgFeedback, setMsgFeedback] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  // Admin Login Modal
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  const refreshAll = useCallback(async (markRead = false) => {
    const devId = await registerAnonymousDevice();
    setDeviceId(devId);
    const [, bcs, conv] = await Promise.all([
      fetchRemoteAppControlConfig(),
      fetchBroadcasts(),
      fetchDeviceConversation(devId),
    ]);
    setBroadcasts(bcs);
    if (conv) {
      setConversation(conv);
      void notifyForNewAdminReplies(conv.messages);
      if (markRead && conv.unreadByUser > 0) {
        void markDeviceMessagesRead(devId);
      }
    }
    void notifyForNewBroadcasts(bcs);
  }, []);

  useEffect(() => {
    const unsubCfg = subscribeAppControlConfig((cfg) => setConfig(cfg));
    const unsubSession = subscribeAdminSession((sess) => {
      setAdminSession(sess);
      if (!sess) setAdminVerified(false);
    });
    void loadAppControlConfig();
    void getOrCreateDeviceId().then(setDeviceId);
    void loadStoredAdminSession().then(async (sess) => {
      if (sess) {
        const verified = await verifyAdminSessionWithServer();
        setAdminVerified(verified.ok);
      }
    });
    return () => {
      unsubCfg();
      unsubSession();
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshAll(true);
      if (getCachedAdminSession()) {
        void verifyAdminSessionWithServer().then((v) => setAdminVerified(v.ok));
      }
    }, [refreshAll]),
  );

  const onPullRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAll(true);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSendMessage = async () => {
    const clean = msgText.trim();
    if (!clean || sendingMsg) return;
    setSendingMsg(true);
    setMsgFeedback("");
    try {
      const devId = deviceId || (await getOrCreateDeviceId());
      const res = await sendDeviceMessage(devId, clean);
      if (res.ok && res.conversation) {
        setConversation(res.conversation);
        setMsgText("");
        setMsgFeedback("تم إرسال رسالتك إلى الإدارة بنجاح ✓");
      } else {
        setMsgFeedback(res.error || "تعذّر إرسال الرسالة.");
      }
    } finally {
      setSendingMsg(false);
    }
  };

  const handleAdminLogin = async () => {
    if (loggingIn) return;
    setLoggingIn(true);
    setLoginError("");
    try {
      const res = await loginAsAdmin(emailInput, passwordInput);
      if (!res.ok) {
        setLoginError(res.error || "بيانات الدخول غير صحيحة.");
        return;
      }
      setAdminVerified(true);
      setLoginModalOpen(false);
      setPasswordInput("");
      setTimeout(() => {
        router.push("/admin" as never);
      }, 90);
    } finally {
      setLoggingIn(false);
    }
  };

  const handleAdminLogout = async () => {
    await logoutAdmin();
    setAdminVerified(false);
  };

  const shortDeviceCode = deviceId ? deviceId.slice(-6).toUpperCase() : "—";

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: C.paper }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={s.page}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onPullRefresh()} colors={[C.green]} />}
        >
          {/* Header */}
          <View style={s.header}>
            <View style={s.headerTitleBox}>
              <Text style={s.headerTitle}>الإعلانات والتواصل</Text>
              <Text style={s.headerSub}>الإعلانات المعتمدة · الرسائل العامة · التواصل المباشر مع الإدارة</Text>
            </View>
            <View style={s.deviceBadge}>
              <MaterialCommunityIcons name="cellphone-check" size={13} color={C.greenDark} />
              <Text style={s.deviceBadgeText}>جهاز #{shortDeviceCode}</Text>
            </View>
          </View>

          {/* Active Approved Ads Carousel */}
          {config.showAdsBanner && (
            <AdBanner
              ads={config.ads}
              placement="top"
              showSubmitButton
              onPressAd={(ad) => void trackAdClick(ad.id)}
            />
          )}

          {/* General Broadcasts from Admin */}
          <View style={s.card}>
            <View style={s.cardHeader}>
              <View style={s.cardTitleRow}>
                <MaterialCommunityIcons name="bullhorn-variant-outline" size={18} color={C.greenDark} />
                <Text style={s.cardTitle}>رسائل وإشعارات الإدارة</Text>
              </View>
              <Text style={s.countPill}>{broadcasts.length}</Text>
            </View>
            {broadcasts.length === 0 ? (
              <Text style={s.emptyNote}>لا توجد رسائل عامة من الإدارة حاليًا.</Text>
            ) : (
              <View style={{ gap: 8 }}>
                {broadcasts.slice(0, 6).map((b) => (
                  <View key={b.id} style={s.broadcastItem}>
                    <View style={s.broadcastHead}>
                      <Text style={s.broadcastTitle}>{b.title}</Text>
                      <Text style={s.timeText}>{formatShortTime(b.createdAt)}</Text>
                    </View>
                    <Text style={s.broadcastBody}>{b.body}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* Admin Entry Card (Only verified Admin can open the panel) */}
          <View style={s.adminCard}>
            <View style={s.cardTitleRow}>
              <MaterialCommunityIcons name="shield-account-outline" size={19} color={C.greenDark} />
              <Text style={s.cardTitle}>إدارة التطبيق</Text>
            </View>
            {adminSession && adminVerified ? (
              <View style={{ gap: 8 }}>
                <Text style={s.helperText}>
                  مسجّل الدخول كمسؤول: <Text style={{ fontWeight: "800", color: C.ink }}>{adminSession.email}</Text>
                </Text>
                <View style={s.adminBtnRow}>
                  <Pressable
                    onPress={() => router.push("/admin" as never)}
                    style={({ pressed }) => [s.openAdminBtn, pressed && s.pressed]}
                  >
                    <MaterialCommunityIcons name="view-dashboard-outline" size={18} color={C.white} />
                    <Text style={s.openAdminBtnText}>فتح لوحة تحكم المسؤول</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleAdminLogout()}
                    style={({ pressed }) => [s.logoutBtn, pressed && s.pressed]}
                  >
                    <MaterialCommunityIcons name="logout" size={17} color={C.danger} />
                    <Text style={s.logoutBtnText}>خروج</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                <Text style={s.helperText}>
                  الدخول مخصص لمسؤول التطبيق فقط باستخدام البريد الإلكتروني وكلمة المرور للتحكم بالإعلانات والرسائل والإحصائيات.
                </Text>
                <Pressable
                  onPress={() => {
                    setLoginError("");
                    setPasswordInput("");
                    setLoginModalOpen(true);
                  }}
                  style={({ pressed }) => [s.adminLoginBtn, pressed && s.pressed]}
                >
                  <MaterialCommunityIcons name="lock-outline" size={17} color={C.white} />
                  <Text style={s.adminLoginBtnText}>دخول المسؤول</Text>
                </Pressable>
              </View>
            )}
          </View>

          {/* Support Inbox — Visible ONLY to verified Admin inside app management */}
          {adminSession && adminVerified && (
            <View style={s.card}>
              <View style={s.cardHeader}>
                <View style={s.cardTitleRow}>
                  <MaterialCommunityIcons name="message-text-outline" size={18} color={C.greenDark} />
                  <Text style={s.cardTitle}>صندوق التواصل مع الإدارة</Text>
                </View>
                {!!conversation?.unreadByUser && conversation.unreadByUser > 0 && (
                  <View style={s.unreadPill}>
                    <Text style={s.unreadPillText}>{conversation.unreadByUser} رد جديد</Text>
                  </View>
                )}
              </View>
              <Text style={s.helperText}>
                مخصّص للمسؤول فقط داخل إدارة التطبيق ولا يظهر للمستخدمين في الخارج.
              </Text>

              {conversation && conversation.messages.length > 0 ? (
                <View style={s.chatBox}>
                  {conversation.messages.slice(-20).map((m) => {
                    const isAdmin = m.sender === "admin";
                    return (
                      <View
                        key={m.id}
                        style={[s.msgBubble, isAdmin ? s.msgBubbleAdmin : s.msgBubbleUser]}
                      >
                        <Text style={[s.msgSender, isAdmin && { color: C.greenDark }]}>
                          {isAdmin ? "رد الإدارة" : "أنت"}
                        </Text>
                        <Text style={s.msgBody}>{m.text}</Text>
                        <Text style={s.msgTime}>{formatShortTime(m.createdAt)}</Text>
                      </View>
                    );
                  })}
                </View>
              ) : (
                <Text style={s.emptyNote}>لم ترسل أي رسائل بعد. اكتب رسالتك بالأسفل للتواصل مع المسؤول.</Text>
              )}

              <View style={s.composeRow}>
                <TextInput
                  value={msgText}
                  onChangeText={setMsgText}
                  placeholder="اكتب رسالتك للإدارة هنا..."
                  placeholderTextColor="#8B9B97"
                  style={s.composeInput}
                  multiline
                  maxLength={800}
                  textAlign="right"
                />
                <Pressable
                  onPress={() => void handleSendMessage()}
                  disabled={sendingMsg || !msgText.trim()}
                  style={[s.sendBtn, (!msgText.trim() || sendingMsg) && { opacity: 0.55 }]}
                >
                  {sendingMsg ? (
                    <ActivityIndicator size="small" color={C.white} />
                  ) : (
                    <>
                      <MaterialCommunityIcons name="send" size={16} color={C.white} />
                      <Text style={s.sendBtnText}>إرسال</Text>
                    </>
                  )}
                </Pressable>
              </View>
              {!!msgFeedback && <Text style={s.feedbackText}>{msgFeedback}</Text>}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Admin Email + Password Login Modal */}
      <Modal
        visible={loginModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLoginModalOpen(false)}
      >
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <View style={s.modalHeader}>
              <MaterialCommunityIcons name="shield-crown-outline" size={22} color={C.greenDark} />
              <Text style={s.modalTitle}>دخول المسؤول</Text>
            </View>
            <Text style={s.modalSub}>
              أدخل البريد الإلكتروني وكلمة المرور الخاصة بحساب المسؤول للتحقق من جهة السيرفر.
            </Text>

            <TextInput
              value={emailInput}
              onChangeText={(t) => {
                setEmailInput(t);
                setLoginError("");
              }}
              placeholder="البريد الإلكتروني للمسؤول"
              placeholderTextColor="#8B9B97"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              style={[s.modalInput, { textAlign: "left" }]}
            />
            <TextInput
              value={passwordInput}
              onChangeText={(t) => {
                setPasswordInput(t);
                setLoginError("");
              }}
              placeholder="كلمة المرور"
              placeholderTextColor="#8B9B97"
              secureTextEntry
              autoCapitalize="none"
              style={s.modalInput}
              onSubmitEditing={() => void handleAdminLogin()}
            />

            {!!loginError && <Text style={s.loginErrorText}>{loginError}</Text>}

            <View style={s.modalActions}>
              <Pressable
                onPress={() => setLoginModalOpen(false)}
                disabled={loggingIn}
                style={s.modalCancelBtn}
              >
                <Text style={s.modalCancelText}>إلغاء</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleAdminLogin()}
                disabled={loggingIn || !emailInput.trim() || !passwordInput}
                style={[
                  s.modalSubmitBtn,
                  (loggingIn || !emailInput.trim() || !passwordInput) && { opacity: 0.6 },
                ]}
              >
                {loggingIn ? (
                  <ActivityIndicator size="small" color={C.white} />
                ) : (
                  <Text style={s.modalSubmitText}>دخول</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 28, gap: 12 },
  header: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: C.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.line,
    padding: 13,
    gap: 8,
  },
  headerTitleBox: { flex: 1, gap: 2 },
  headerTitle: { color: C.ink, fontSize: 17, fontWeight: "800", textAlign: "right" },
  headerSub: { color: C.muted, fontSize: 11, textAlign: "right" },
  deviceBadge: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    backgroundColor: C.mint,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  deviceBadgeText: { color: C.greenDark, fontSize: 10.5, fontWeight: "800" },
  card: {
    backgroundColor: C.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.line,
    padding: 13,
    gap: 9,
  },
  adminCard: {
    backgroundColor: "#F9FCFA",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#CBE3D7",
    padding: 13,
    gap: 9,
  },
  cardHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  cardTitleRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
  cardTitle: { color: C.ink, fontSize: 14, fontWeight: "800", textAlign: "right" },
  countPill: {
    backgroundColor: C.mint,
    color: C.greenDark,
    fontSize: 11,
    fontWeight: "800",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: "hidden",
  },
  unreadPill: {
    backgroundColor: "#DC2626",
    borderRadius: 9,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  unreadPillText: { color: C.white, fontSize: 10.5, fontWeight: "800" },
  emptyNote: { color: C.muted, fontSize: 12, textAlign: "right", lineHeight: 18 },
  helperText: { color: C.muted, fontSize: 11.5, textAlign: "right", lineHeight: 17 },
  broadcastItem: {
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: C.warnBorder,
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  broadcastHead: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 6 },
  broadcastTitle: { flex: 1, color: C.warnText, fontSize: 13, fontWeight: "800", textAlign: "right" },
  broadcastBody: { color: C.ink, fontSize: 12, lineHeight: 18, textAlign: "right" },
  timeText: { color: C.muted, fontSize: 10 },
  chatBox: { gap: 7, maxHeight: 260 },
  msgBubble: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, gap: 3, maxWidth: "92%" },
  msgBubbleUser: {
    alignSelf: "flex-end",
    backgroundColor: "#EDF5F1",
    borderWidth: 1,
    borderColor: "#CEE4DA",
  },
  msgBubbleAdmin: {
    alignSelf: "flex-start",
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#86EFAC",
  },
  msgSender: { fontSize: 10, fontWeight: "800", color: C.muted, textAlign: "right" },
  msgBody: { fontSize: 12.5, color: C.ink, textAlign: "right", lineHeight: 18 },
  msgTime: { fontSize: 9.5, color: C.muted, textAlign: "left" },
  composeRow: { flexDirection: "row-reverse", alignItems: "flex-end", gap: 8, marginTop: 4 },
  composeInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 100,
    backgroundColor: "#F6F9F7",
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
    color: C.ink,
  },
  sendBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: C.green,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 44,
  },
  sendBtnText: { color: C.white, fontSize: 12.5, fontWeight: "800" },
  feedbackText: { color: C.greenDark, fontSize: 11.5, fontWeight: "700", textAlign: "right" },
  adminBtnRow: { flexDirection: "row-reverse", gap: 8 },
  openAdminBtn: {
    flex: 1,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: C.greenDark,
    borderRadius: 12,
    paddingVertical: 11,
  },
  openAdminBtnText: { color: C.white, fontSize: 13, fontWeight: "800" },
  logoutBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: C.dangerBg,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  logoutBtnText: { color: C.danger, fontSize: 12.5, fontWeight: "800" },
  adminLoginBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: C.ink,
    borderRadius: 12,
    paddingVertical: 11,
  },
  adminLoginBtnText: { color: C.white, fontSize: 13, fontWeight: "800" },
  pressed: { opacity: 0.88 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(10, 26, 23, 0.56)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    backgroundColor: C.white,
    borderRadius: 18,
    padding: 18,
    gap: 10,
  },
  modalHeader: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  modalTitle: { color: C.ink, fontSize: 17, fontWeight: "800" },
  modalSub: { color: C.muted, fontSize: 12, textAlign: "right", lineHeight: 18 },
  modalInput: {
    backgroundColor: "#F6F9F7",
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: C.ink,
    textAlign: "right",
  },
  loginErrorText: {
    color: C.danger,
    backgroundColor: C.dangerBg,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    fontWeight: "700",
    textAlign: "right",
  },
  modalActions: { flexDirection: "row-reverse", gap: 8, marginTop: 4 },
  modalCancelBtn: {
    flex: 1,
    backgroundColor: "#EDF2EF",
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: "center",
  },
  modalCancelText: { color: C.ink, fontSize: 13, fontWeight: "800" },
  modalSubmitBtn: {
    flex: 1.4,
    backgroundColor: C.greenDark,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: "center",
  },
  modalSubmitText: { color: C.white, fontSize: 13.5, fontWeight: "800" },
});
