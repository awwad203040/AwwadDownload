import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { SafeAreaView } from "react-native-safe-area-context";
import { getControlApiBaseUrl } from "@/lib/app-control";
import {
  DEFAULT_ADVERTISER_WHATSAPP,
  normalizeWhatsAppDigits,
} from "@/shared/app-control";

const C = {
  ink: "#152F35",
  muted: "#6F8180",
  paper: "#F4F6F4",
  white: "#FFFFFF",
  line: "#E1E9E4",
  green: "#15866D",
  greenDark: "#0F5C4E",
  mint: "#E6F4EE",
  wa: "#16A34A",
  warnBg: "#FEF3C7",
  warnText: "#92400E",
};

/**
 * Delegates ad submission (text / banner / image / video) to the hosted HTML5
 * form inside Chrome Custom Tabs (expo-web-browser). This completely avoids
 * Android's DocumentPicker + singleTask white-screen crash on Samsung One UI
 * while preserving the existing native runtimeVersion for zero-reinstall OTA.
 */
export default function SubmitAdScreen() {
  const router = useRouter();
  const submitUrl = `${getControlApiBaseUrl()}/submit-ad`;

  const goBackSafely = () => {
    try {
      if (router.canGoBack()) router.back();
      else router.replace("/" as never);
    } catch {
      router.replace("/" as never);
    }
  };

  const openSubmitForm = async () => {
    try {
      await WebBrowser.openBrowserAsync(submitUrl, {
        toolbarColor: C.greenDark,
        controlsColor: C.white,
        showTitle: true,
      });
    } catch {
      try {
        await Linking.openURL(submitUrl);
      } catch {
        Alert.alert("تنبيه", "تعذّر فتح نموذج الإعلانات. تحقق من اتصال الإنترنت وأعد المحاولة.");
      }
    }
  };

  const openAdminWhatsApp = () => {
    const digits = normalizeWhatsAppDigits(DEFAULT_ADVERTISER_WHATSAPP);
    const msg = encodeURIComponent("مرحبًا إدارة تطبيق عواد تحميل، أرغب في إضافة إعلان داخل التطبيق.");
    void Linking.openURL(`https://wa.me/${digits}?text=${msg}`).catch(() => {
      Alert.alert("واتساب", `تواصل معنا عبر الرقم: ${DEFAULT_ADVERTISER_WHATSAPP}`);
    });
  };

  return (
    <SafeAreaView edges={["top", "left", "right", "bottom"]} style={{ flex: 1, backgroundColor: C.paper }}>
      <View style={s.topBar}>
        <Pressable onPress={goBackSafely} style={s.backBtn}>
          <MaterialCommunityIcons name="arrow-right" size={20} color={C.ink} />
        </Pressable>
        <View style={s.topCopy}>
          <Text style={s.topTitle}>أضف إعلانك داخل التطبيق</Text>
          <Text style={s.topSub}>نص · بنر · صورة · فيديو — بدون أي إغلاق مفاجئ</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={s.page} showsVerticalScrollIndicator={false}>
        <View style={s.card}>
          <View style={s.iconWrap}>
            <MaterialCommunityIcons name="bullhorn-variant-outline" size={38} color={C.greenDark} />
          </View>
          <Text style={s.title}>نموذج إضافة الإعلانات الآمن والسريع</Text>
          <Text style={s.desc}>
            يمكنك إضافة إعلان <Text style={s.bold}>نصي أو بنر أو صورة أو فيديو</Text> وتحديد مدة الظهور (يوم / يومان / أسبوع / أسبوعان / شهر / عدد أيام مخصص) بسهولة.
          </Text>

          <View style={s.noticeBox}>
            <MaterialCommunityIcons name="shield-check-outline" size={18} color={C.warnText} />
            <Text style={s.noticeText}>
              لا يظهر أي إعلان للمستخدمين إلا بعد مراجعة وموافقة المسؤول عبر واتساب.
            </Text>
          </View>

          <Pressable onPress={() => void openSubmitForm()} style={s.primaryBtn}>
            <MaterialCommunityIcons name="upload-outline" size={20} color={C.white} />
            <Text style={s.primaryBtnText}>فتح نموذج إضافة الإعلان ورفع الوسائط</Text>
          </Pressable>

          <Pressable onPress={openAdminWhatsApp} style={s.waBtn}>
            <MaterialCommunityIcons name="whatsapp" size={20} color={C.white} />
            <Text style={s.waBtnText}>تواصل مباشر مع المسؤول عبر واتساب</Text>
          </Pressable>

          <Text style={s.phoneHint}>
            رقم واتساب المسؤول:{" "}
            <Text style={{ writingDirection: "ltr" }}>{DEFAULT_ADVERTISER_WHATSAPP}</Text>
          </Text>

          <Pressable onPress={goBackSafely} style={s.secondaryBtn}>
            <Text style={s.secondaryBtnText}>العودة للرئيسية</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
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
  page: { padding: 16, flexGrow: 1, justifyContent: "center" },
  card: {
    backgroundColor: C.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.line,
    padding: 20,
    alignItems: "center",
    gap: 12,
  },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: C.mint,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: C.ink, fontSize: 18, fontWeight: "800", textAlign: "center" },
  desc: { color: C.muted, fontSize: 13, lineHeight: 22, textAlign: "center" },
  bold: { color: C.ink, fontWeight: "800" },
  noticeBox: {
    width: "100%",
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
    backgroundColor: C.warnBg,
    borderRadius: 12,
    padding: 11,
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  noticeText: { flex: 1, color: C.warnText, fontSize: 11.5, lineHeight: 17, textAlign: "right", fontWeight: "700" },
  primaryBtn: {
    width: "100%",
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: C.green,
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 4,
  },
  primaryBtnText: { color: C.white, fontSize: 14, fontWeight: "800" },
  waBtn: {
    width: "100%",
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: C.wa,
    borderRadius: 14,
    paddingVertical: 13,
  },
  waBtnText: { color: C.white, fontSize: 13.5, fontWeight: "800" },
  phoneHint: { color: C.muted, fontSize: 12, fontWeight: "700" },
  secondaryBtn: {
    width: "100%",
    backgroundColor: "#EEF4F0",
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: "center",
  },
  secondaryBtnText: { color: C.ink, fontSize: 13, fontWeight: "700" },
});
