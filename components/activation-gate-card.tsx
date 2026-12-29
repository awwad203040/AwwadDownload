import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  submitActivationRequest,
  verifyActivationCode,
} from "@/lib/app-control";
import {
  buildUserToAdminWhatsAppUrl,
  shortDeviceCode,
  type PublicActivationState,
} from "@/shared/app-control";

type Props = {
  deviceId: string;
  adminWhatsapp: string;
  message: string;
  state: PublicActivationState | null;
  onStateChange: (next: PublicActivationState) => void;
  onRefreshStatus: () => Promise<void>;
};

export function ActivationGateCard({
  deviceId,
  adminWhatsapp,
  message,
  state,
  onStateChange,
  onRefreshStatus,
}: Props) {
  const [phone, setPhone] = useState(state?.phone || "");
  const [name, setName] = useState(state?.name || "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [isError, setIsError] = useState(false);

  const status = state?.status || "none";
  const effectivePhone = (state?.phone || phone).trim();
  const waUrl =
    state?.whatsappContactUrl ||
    (effectivePhone
      ? buildUserToAdminWhatsAppUrl({
          adminWhatsapp,
          phone: effectivePhone,
          name: (state?.name || name).trim(),
          deviceId,
          platform: "android",
        })
      : "");

  const handleRegister = async () => {
    if (busy) return;
    if (!phone.trim()) {
      setIsError(true);
      setFeedback("أدخل رقم هاتفك أولًا.");
      return;
    }
    setBusy(true);
    setFeedback("");
    setIsError(false);
    try {
      const res = await submitActivationRequest({
        deviceId,
        phone: phone.trim(),
        name: name.trim(),
        platform: "android",
      });
      if (res.state) onStateChange(res.state);
      if (res.ok) {
        setIsError(false);
        setFeedback("تم تسجيل رقمك بنجاح! اضغط الآن على زر واتساب لإرسال طلبك للمسؤول والحصول على كود التفعيل.");
      } else {
        setIsError(true);
        setFeedback(res.error || "تعذّر تسجيل رقم الهاتف.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenWhatsApp = async () => {
    if (!waUrl) return;
    try {
      await Linking.openURL(waUrl);
    } catch {
      setIsError(true);
      setFeedback("تعذّر فتح تطبيق واتساب على هذا الجهاز.");
    }
  };

  const handleVerifyCode = async () => {
    if (busy) return;
    if (!code.trim()) {
      setIsError(true);
      setFeedback("أدخل كود التفعيل المرسل إليك على واتساب.");
      return;
    }
    setBusy(true);
    setFeedback("");
    setIsError(false);
    try {
      const res = await verifyActivationCode({ deviceId, code: code.trim(), platform: "android" });
      if (res.state) onStateChange(res.state);
      if (res.ok && res.activated) {
        setCode("");
        setIsError(false);
        setFeedback("تم تفعيل جهازك بنجاح! يمكنك التحميل الآن.");
      } else {
        setIsError(true);
        setFeedback(res.error || "كود التفعيل غير صحيح.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={s.card}>
      <View style={s.headerRow}>
        <MaterialCommunityIcons
          name={status === "blocked" ? "shield-off-outline" : "whatsapp"}
          size={22}
          color={status === "blocked" ? "#B42318" : "#0F6656"}
        />
        <View style={{ flex: 1 }}>
          <Text style={[s.title, status === "blocked" && { color: "#B42318" }]}>
            {status === "blocked" ? "هذا الجهاز موقوف من التحميل" : "تفعيل التحميل عبر واتساب"}
          </Text>
          <Text style={s.subCode}>كود الجهاز: {shortDeviceCode(deviceId)}</Text>
        </View>
        <Pressable
          disabled={busy}
          onPress={() => {
            setBusy(true);
            void onRefreshStatus().finally(() => setBusy(false));
          }}
          style={s.refreshChip}
        >
          <Text style={s.refreshText}>تحديث</Text>
        </Pressable>
      </View>

      <Text style={s.desc}>{message}</Text>

      {status === "blocked" ? (
        <Text style={s.blockedNote}>
          تم إيقاف صلاحية التحميل لهذا الجهاز بواسطة إدارة التطبيق.
        </Text>
      ) : (
        <>
          <Text style={s.stepLabel}>١. سجّل رقم هاتفك</Text>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="رقم الهاتف مع رمز الدولة (مثال: +201001234567)"
            placeholderTextColor="#8B9B97"
            keyboardType="phone-pad"
            style={s.input}
            textAlign="left"
          />
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="الاسم (اختياري)"
            placeholderTextColor="#8B9B97"
            style={s.input}
            textAlign="right"
          />
          <Pressable
            disabled={busy || !deviceId}
            onPress={() => void handleRegister()}
            style={[s.primaryBtn, (busy || !deviceId) && { opacity: 0.6 }]}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <MaterialCommunityIcons name="phone-check-outline" size={17} color="#FFFFFF" />
            )}
            <Text style={s.primaryBtnText}>
              {status === "pending" || status === "approved" ? "تحديث رقم الهاتف المسجّل" : "تسجيل الرقم وطلب التفعيل"}
            </Text>
          </Pressable>

          {(status === "pending" || status === "approved") && (
            <>
              <View style={s.statusBadge}>
                <Text style={s.statusBadgeText}>
                  {status === "approved"
                    ? "تمت موافقة الإدارة! أدخل كود التفعيل المرسل لك على واتساب أدناه."
                    : "طلبك مسجّل وبانتظار موافقة المسؤول على واتساب."}
                </Text>
              </View>

              {!!waUrl && (
                <Pressable onPress={() => void handleOpenWhatsApp()} style={s.waBtn}>
                  <MaterialCommunityIcons name="whatsapp" size={18} color="#FFFFFF" />
                  <Text style={s.waBtnText}>٢. التواصل مع المسؤول عبر واتساب</Text>
                </Pressable>
              )}
            </>
          )}

          <Text style={s.stepLabel}>
            {status === "pending" || status === "approved"
              ? "٣. أدخل كود التفعيل"
              : "أو لديك كود تفعيل بالفعل (جوال / كمبيوتر)؟ أدخله مباشرة"}
          </Text>
          <View style={s.codeRow}>
            <TextInput
              value={code}
              onChangeText={setCode}
              placeholder="أدخل الكود (6 أرقام)"
              placeholderTextColor="#8B9B97"
              keyboardType="number-pad"
              maxLength={10}
              style={[s.input, { flex: 1, fontSize: 16, fontWeight: "800", letterSpacing: 2 }]}
              textAlign="center"
            />
            <Pressable
              disabled={busy || !code.trim()}
              onPress={() => void handleVerifyCode()}
              style={[s.verifyBtn, (busy || !code.trim()) && { opacity: 0.6 }]}
            >
              <Text style={s.verifyBtnText}>تفعيل الآن</Text>
            </Pressable>
          </View>
        </>
      )}

      {!!feedback && (
        <View style={[s.feedbackBox, isError ? s.feedbackErr : s.feedbackOk]}>
          <Text style={[s.feedbackText, isError ? { color: "#B42318" } : { color: "#0F6656" }]}>
            {feedback}
          </Text>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: "#FFFDF5",
    borderWidth: 1.5,
    borderColor: "#FCD34D",
    borderRadius: 16,
    padding: 13,
    gap: 8,
  },
  headerRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
  },
  title: {
    color: "#152F35",
    fontSize: 14.5,
    fontWeight: "900",
    textAlign: "right",
  },
  subCode: {
    color: "#6F8180",
    fontSize: 11,
    fontWeight: "700",
    textAlign: "right",
  },
  refreshChip: {
    backgroundColor: "#EAF4EE",
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  refreshText: {
    color: "#0F6656",
    fontSize: 11,
    fontWeight: "800",
  },
  desc: {
    color: "#78350F",
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: "right",
    fontWeight: "700",
  },
  blockedNote: {
    color: "#B42318",
    fontSize: 12.5,
    fontWeight: "800",
    textAlign: "right",
    backgroundColor: "#FEECEB",
    padding: 9,
    borderRadius: 10,
  },
  stepLabel: {
    color: "#152F35",
    fontSize: 12,
    fontWeight: "800",
    textAlign: "right",
    marginTop: 2,
  },
  input: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D6E2DC",
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
    color: "#152F35",
  },
  primaryBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: "#0F6656",
    borderRadius: 11,
    paddingVertical: 10,
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  statusBadge: {
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    borderRadius: 10,
    padding: 8,
  },
  statusBadgeText: {
    color: "#0F6656",
    fontSize: 12,
    fontWeight: "800",
    textAlign: "right",
    lineHeight: 18,
  },
  waBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: "#15803D",
    borderRadius: 11,
    paddingVertical: 11,
  },
  waBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "900",
  },
  codeRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
  },
  verifyBtn: {
    backgroundColor: "#15866D",
    borderRadius: 11,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  verifyBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "900",
  },
  feedbackBox: {
    borderRadius: 10,
    padding: 8,
  },
  feedbackOk: {
    backgroundColor: "#ECFDF5",
  },
  feedbackErr: {
    backgroundColor: "#FEECEB",
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: "700",
    textAlign: "right",
    lineHeight: 18,
  },
});
