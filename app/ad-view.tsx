import { Component, useCallback, useEffect, useMemo, useState, type ErrorInfo, type ReactNode } from "react";
import {
  Animated,
  BackHandler,
  Dimensions,
  Easing,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { VideoView, useVideoPlayer } from "expo-video";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  fetchRemoteAppControlConfig,
  getCachedAppControlConfig,
  loadAppControlConfig,
  subscribeAppControlConfig,
} from "@/lib/app-control";
import {
  adContentTypeLabel,
  cleanWhatsAppDisplayPhone,
  DEFAULT_ADVERTISER_WHATSAPP,
  isVideoMediaUrl,
  normalizeWhatsAppDigits,
  type AdBannerItem,
  type AppControlConfig,
} from "@/shared/app-control";

const C = {
  ink: "#152F35",
  muted: "#647675",
  paper: "#F4F6F4",
  white: "#FFFFFF",
  line: "#E1E9E4",
  green: "#15866D",
  greenDark: "#0F6656",
  mint: "#E6F4EE",
};

const SCREEN_WIDTH = Dimensions.get("window").width;
const BANNER_WIDTH = Math.max(260, SCREEN_WIDTH - 32);

class VideoPlayerBoundary extends Component<
  { uri: string; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Fallback UI handles playback safely without crashing AdLandingScreen
  }

  render() {
    if (this.state.hasError) {
      return (
        <View style={[s.videoWrap, { padding: 18, alignItems: "center", justifyContent: "center", gap: 10 }]}>
          <MaterialCommunityIcons name="play-circle-outline" size={38} color={C.white} />
          <Text style={{ color: C.white, fontSize: 13, fontWeight: "700", textAlign: "center" }}>
            تعذّر تشغيل الفيديو داخل الصفحة
          </Text>
          <Pressable
            onPress={() => void Linking.openURL(this.props.uri).catch(() => undefined)}
            style={{
              backgroundColor: C.green,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 10,
            }}
          >
            <Text style={{ color: C.white, fontSize: 12.5, fontWeight: "800" }}>تشغيل الفيديو مباشرة</Text>
          </Pressable>
        </View>
      );
    }
    return this.props.children;
  }
}

function FlashVideoPlayer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = true;
    instance.muted = false;
    instance.play();
  });

  return (
    <View style={s.videoWrap}>
      <VideoView
        player={player}
        style={s.videoBox}
        nativeControls
        fullscreenOptions={{ enable: true }}
        contentFit="contain"
      />
    </View>
  );
}

export default function AdLandingScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const [config, setConfig] = useState<AppControlConfig>(getCachedAppControlConfig);
  const [bannerIndex, setBannerIndex] = useState(0);
  const [zoomUri, setZoomUri] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [flashAnim] = useState(() => new Animated.Value(0));
  const [tickerAnim] = useState(() => new Animated.Value(0));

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
      if (zoomUri) {
        setZoomUri(null);
        return true;
      }
      goBackSafely();
      return true;
    });
    return () => sub.remove();
  }, [goBackSafely, zoomUri]);

  useEffect(() => {
    const unsub = subscribeAppControlConfig((cfg) => setConfig(cfg));
    void loadAppControlConfig().then(() => fetchRemoteAppControlConfig());
    return unsub;
  }, []);

  const ad: AdBannerItem | undefined = useMemo(() => {
    if (params.id) {
      const found = config.ads.find((item) => item.id === params.id);
      if (found) return found;
    }
    return config.ads.find((item) => item.isActive) ?? config.ads[0];
  }, [config.ads, params.id]);

  useEffect(() => {
    if (!ad || ad.flashStyle === "none") return;
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(flashAnim, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(flashAnim, {
          toValue: 0,
          duration: 1100,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    pulseLoop.start();

    const tickerLoop = Animated.loop(
      Animated.timing(tickerAnim, {
        toValue: 1,
        duration: 4200,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    if (ad.flashStyle === "ticker") {
      tickerLoop.start();
    }

    return () => {
      pulseLoop.stop();
      tickerLoop.stop();
    };
  }, [ad, flashAnim, tickerAnim]);

  const allBanners = useMemo(() => {
    if (!ad) return [];
    const merged = [...(ad.banners || []), ...(ad.imageUrl ? [ad.imageUrl] : [])];
    return Array.from(new Set(merged.filter(Boolean)));
  }, [ad]);

  if (!ad) {
    return (
      <SafeAreaView edges={["top", "left", "right", "bottom"]} style={{ flex: 1, backgroundColor: C.paper }}>
        <View style={s.topBar}>
          <Pressable onPress={goBackSafely} style={s.backBtn}>
            <MaterialCommunityIcons name="arrow-right" size={19} color={C.ink} />
            <Text style={s.backText}>رجوع</Text>
          </Pressable>
          <Text style={s.topTitle}>صفحة الإعلان</Text>
        </View>
        <View style={s.emptyWrap}>
          <MaterialCommunityIcons name="bullhorn-outline" size={44} color={C.muted} />
          <Text style={s.emptyText}>لم يتم العثور على هذا الإعلان أو تم إيقافه.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const accent = ad.accentColor || "#0F5C4E";
  const hasFlashMedia = !!ad.flashMediaUrl;
  const flashIsVideo = hasFlashMedia && (ad.adType === "video" || isVideoMediaUrl(ad.flashMediaUrl));
  const waPhone = cleanWhatsAppDisplayPhone(
    ad.contactPhone || (ad.id === "ad-default-promo" ? DEFAULT_ADVERTISER_WHATSAPP : ""),
  );
  const waDigits = waPhone ? normalizeWhatsAppDigits(waPhone) : "";

  const flashGlowOpacity = flashAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ad.flashStyle === "neon" ? [0.4, 1] : [0.22, 0.55],
  });

  const tickerTranslate = tickerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-180, 180],
  });

  const handleOpenTarget = () => {
    if (!ad.targetUrl) return;
    void Linking.openURL(ad.targetUrl).catch(() => undefined);
  };

  const handleOpenWhatsApp = () => {
    if (!waDigits) return;
    const msg = encodeURIComponent(`مرحبًا، أتواصل بخصوص إعلان: ${ad.title}`);
    void Linking.openURL(`https://wa.me/${waDigits}?text=${msg}`).catch(() => undefined);
  };

  const handleCall = () => {
    if (!ad.contactPhone) return;
    const cleaned = ad.contactPhone.replace(/[^0-9+]/g, "");
    const telNumber = cleaned.startsWith("00") ? `+${cleaned.slice(2)}` : cleaned;
    void Linking.openURL(`tel:${telNumber}`).catch(() => undefined);
  };

  const handleShareAd = async () => {
    const parts = [ad.title, ad.subtitle, ad.fullDescription, ad.targetUrl].filter(Boolean);
    await Share.share({ message: parts.join("\n\n") }).catch(() => undefined);
  };

  return (
    <SafeAreaView edges={["top", "left", "right", "bottom"]} style={{ flex: 1, backgroundColor: C.paper }}>
      {/* Top Bar */}
      <View style={s.topBar}>
        <Pressable onPress={goBackSafely} style={s.backBtn}>
          <MaterialCommunityIcons name="arrow-right" size={19} color={C.ink} />
          <Text style={s.backText}>رجوع للتطبيق</Text>
        </Pressable>
        <View style={s.topMid}>
          <Text style={s.topTitle} numberOfLines={1}>{ad.advertiserName || ad.badgeText || "إعلان مميز"}</Text>
          <Text style={s.topSub}>صفحة الإعلان الكاملة</Text>
        </View>
        <Pressable onPress={() => void handleShareAd()} style={s.shareIconBtn} hitSlop={8}>
          <MaterialCommunityIcons name="share-variant-outline" size={18} color={C.greenDark} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={s.page} showsVerticalScrollIndicator={false}>
        {/* Animated Flash Hero Header */}
        <View style={[s.heroCard, { backgroundColor: accent }]}>
          <Animated.View style={[s.heroGlowOne, { opacity: flashGlowOpacity }]} />
          <Animated.View style={[s.heroGlowTwo, { opacity: flashGlowOpacity }]} />

          {ad.flashStyle === "ticker" && (
            <View style={s.tickerBar}>
              <Animated.View style={{ transform: [{ translateX: tickerTranslate }] }}>
                <Text style={s.tickerText}>⚡ {ad.badgeText || "عرض فلاش"} · {ad.title} · {ad.ctaText || "اكتشف الآن"} ⚡</Text>
              </Animated.View>
            </View>
          )}

          <View style={s.heroBadgeRow}>
            <View style={s.heroBadge}>
              <MaterialCommunityIcons
                name={ad.flashStyle === "none" ? "bullhorn-outline" : "flash"}
                size={13}
                color="#FEF08A"
              />
              <Text style={s.heroBadgeText}>{ad.badgeText || adContentTypeLabel(ad.adType)}</Text>
            </View>
            {!!ad.advertiserName && (
              <Text style={s.advertiserLabel} numberOfLines={1}>{ad.advertiserName}</Text>
            )}
          </View>

          <Text style={s.heroTitle}>{ad.title}</Text>
          {!!ad.subtitle && <Text style={s.heroSubtitle}>{ad.subtitle}</Text>}
        </View>

        {/* Flash Media Section (Video MP4 or Animated GIF/Image — uncropped) */}
        {hasFlashMedia && (
          <View style={[s.sectionCard, ad.flashStyle === "neon" && { borderColor: accent, borderWidth: 2 }]}>
            <View style={s.sectionHeader}>
              <View style={s.sectionPill}>
                <MaterialCommunityIcons name="lightning-bolt" size={14} color={C.greenDark} />
                <Text style={s.sectionPillText}>{flashIsVideo ? "فيديو الإعلان الكامل" : "صورة / فلاش الإعلان"}</Text>
              </View>
              {!flashIsVideo && <Text style={s.zoomHint}>اضغط للتكبير</Text>}
            </View>
            {flashIsVideo ? (
              <VideoPlayerBoundary uri={ad.flashMediaUrl}>
                <FlashVideoPlayer uri={ad.flashMediaUrl} />
              </VideoPlayerBoundary>
            ) : (
              <Pressable onPress={() => setZoomUri(ad.flashMediaUrl)} style={s.flashImageWrap}>
                <Image
                  source={{ uri: ad.flashMediaUrl }}
                  style={s.flashImage}
                  contentFit="contain"
                />
              </Pressable>
            )}
          </View>
        )}

        {/* Promotional Banners / Full Images Gallery (uncropped contain) */}
        {allBanners.length > 0 ? (
          <View style={s.bannersSection}>
            <View style={s.sectionHeader}>
              <Text style={s.sectionTitle}>
                {allBanners.length > 1 ? `البنرات والصور الكاملة (${allBanners.length})` : "صورة / بنر الإعلان الكامل"}
              </Text>
              <Text style={s.zoomHint}>اضغط للتكبير بملء الشاشة</Text>
            </View>
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(e) => {
                const idx = Math.round(e.nativeEvent.contentOffset.x / BANNER_WIDTH);
                setBannerIndex(Math.max(0, Math.min(allBanners.length - 1, idx)));
              }}
            >
              {allBanners.map((uri, idx) => (
                <Pressable
                  key={`${uri}-${idx}`}
                  onPress={() => setZoomUri(uri)}
                  style={s.bannerSlide}
                >
                  <Image source={{ uri }} style={s.bannerImage} contentFit="contain" />
                </Pressable>
              ))}
            </ScrollView>
            {allBanners.length > 1 && (
              <View style={s.dotsRow}>
                {allBanners.map((_, i) => (
                  <View key={i} style={[s.dot, i === bannerIndex && [s.dotActive, { backgroundColor: accent }]]} />
                ))}
              </View>
            )}
          </View>
        ) : !hasFlashMedia ? (
          /* Full Text Showcase Card for text-only ads */
          <Animated.View
            style={[
              s.builtInPoster,
              {
                borderColor: accent,
                opacity: ad.flashStyle === "pulse" ? flashAnim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) : 1,
              },
            ]}
          >
            <View style={[s.posterIconCircle, { backgroundColor: `${accent}18` }]}>
              <MaterialCommunityIcons name="text-box-check-outline" size={32} color={accent} />
            </View>
            <Text style={s.posterTitle}>{ad.title}</Text>
            {!!ad.subtitle && <Text style={s.posterSub}>{ad.subtitle}</Text>}
            {!!ad.fullDescription && <Text style={s.posterBody}>{ad.fullDescription}</Text>}
          </Animated.View>
        ) : null}

        {/* Full Ad Details when media is present */}
        {(hasFlashMedia || allBanners.length > 0) && !!ad.fullDescription && (
          <View style={s.sectionCard}>
            <Text style={s.sectionTitle}>تفاصيل الإعلان</Text>
            <Text style={s.fullDescText}>{ad.fullDescription}</Text>
          </View>
        )}

        {/* Promo Code Box */}
        {!!ad.promoCode && (
          <Pressable
            onPress={() => {
              setCopiedCode(true);
              void Share.share({ message: ad.promoCode }).catch(() => undefined);
            }}
            style={s.promoBox}
          >
            <View style={s.promoCopy}>
              <Text style={s.promoLabel}>كود العرض / الخصم</Text>
              <Text style={s.promoValue}>{ad.promoCode}</Text>
            </View>
            <View style={s.promoAction}>
              <MaterialCommunityIcons name="ticket-percent-outline" size={16} color={C.greenDark} />
              <Text style={s.promoActionText}>{copiedCode ? "تم التحديد" : "مشاركة الكود"}</Text>
            </View>
          </Pressable>
        )}

        {/* Primary CTA & Direct Contact Buttons */}
        <View style={s.actionsBox}>
          {!!ad.targetUrl && (
            <Pressable onPress={handleOpenTarget} style={({ pressed }) => [s.primaryCta, { backgroundColor: accent }, pressed && s.pressed]}>
              <MaterialCommunityIcons name="open-in-new" size={18} color={C.white} />
              <Text style={s.primaryCtaText}>{ad.ctaText || "فتح رابط الإعلان"}</Text>
            </Pressable>
          )}

          {(!!waDigits || !!ad.contactPhone) && (
            <View style={s.contactRow}>
              {!!waDigits && (
                <Pressable onPress={handleOpenWhatsApp} style={({ pressed }) => [s.waBtn, pressed && s.pressed]}>
                  <MaterialCommunityIcons name="whatsapp" size={18} color={C.white} />
                  <Text style={s.contactBtnText}>
                    واتساب: <Text style={{ writingDirection: "ltr" }}>{waPhone}</Text>
                  </Text>
                </Pressable>
              )}
              {!!ad.contactPhone && (
                <Pressable onPress={handleCall} style={({ pressed }) => [s.callBtn, pressed && s.pressed]}>
                  <MaterialCommunityIcons name="phone-outline" size={18} color={C.greenDark} />
                  <Text style={s.callBtnText}>اتصال</Text>
                </Pressable>
              )}
            </View>
          )}

          {!ad.targetUrl && !waPhone && (
            <Pressable
              onPress={() => {
                const msg = encodeURIComponent("مرحبًا، أرغب في الإعلان داخل تطبيق عواد تحميل");
                void Linking.openURL(`https://wa.me/201005352684?text=${msg}`).catch(() => undefined);
              }}
              style={({ pressed }) => [s.waBtn, pressed && s.pressed]}
            >
              <MaterialCommunityIcons name="whatsapp" size={18} color={C.white} />
              <Text style={s.contactBtnText}>
                للدعاية والإعلان واتساب: <Text style={{ writingDirection: "ltr" }}>00201005352684</Text>
              </Text>
            </Pressable>
          )}
        </View>
      </ScrollView>

      {/* Full-Screen Zoom Modal for Banners */}
      <Modal visible={!!zoomUri} transparent animationType="fade" onRequestClose={() => setZoomUri(null)}>
        <View style={s.zoomBackdrop}>
          <Pressable onPress={() => setZoomUri(null)} style={s.zoomCloseBtn}>
            <MaterialCommunityIcons name="close" size={24} color={C.white} />
          </Pressable>
          {!!zoomUri && (
            <Image source={{ uri: zoomUri }} style={s.zoomImage} contentFit="contain" />
          )}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  topBar: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: C.white,
    borderBottomWidth: 1,
    borderBottomColor: C.line,
    gap: 8,
  },
  backBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    backgroundColor: C.mint,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  backText: { color: C.greenDark, fontSize: 11, fontWeight: "800" },
  topMid: { flex: 1 },
  topTitle: { color: C.ink, fontSize: 15, fontWeight: "800", textAlign: "right" },
  topSub: { color: C.muted, fontSize: 10, textAlign: "right" },
  shareIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: C.mint,
    alignItems: "center",
    justifyContent: "center",
  },
  page: { padding: 16, gap: 13, paddingBottom: 34 },
  emptyWrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 24 },
  emptyText: { color: C.muted, fontSize: 14, textAlign: "center" },

  heroCard: {
    borderRadius: 20,
    padding: 16,
    gap: 8,
    overflow: "hidden",
    shadowColor: "#0A231E",
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  heroGlowOne: {
    position: "absolute",
    width: 170,
    height: 170,
    borderRadius: 90,
    backgroundColor: "#FFFFFF24",
    top: -70,
    left: -35,
  },
  heroGlowTwo: {
    position: "absolute",
    width: 130,
    height: 130,
    borderRadius: 70,
    backgroundColor: "#FDE68A20",
    bottom: -60,
    right: -20,
  },
  tickerBar: {
    backgroundColor: "#00000033",
    borderRadius: 10,
    paddingVertical: 5,
    paddingHorizontal: 10,
    overflow: "hidden",
    marginBottom: 2,
  },
  tickerText: { color: "#FEF08A", fontSize: 11, fontWeight: "800", textAlign: "center" },
  heroBadgeRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 8 },
  heroBadge: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FFFFFF26",
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  heroBadgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" },
  advertiserLabel: { color: "#E6F7F1", fontSize: 11, fontWeight: "700", flex: 1, textAlign: "left" },
  heroTitle: { color: "#FFFFFF", fontSize: 20, fontWeight: "800", textAlign: "right", lineHeight: 28 },
  heroSubtitle: { color: "#E2F2EC", fontSize: 13, lineHeight: 20, textAlign: "right" },

  sectionCard: {
    backgroundColor: C.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.line,
    padding: 14,
    gap: 10,
  },
  sectionHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { color: C.ink, fontSize: 14, fontWeight: "800", textAlign: "right" },
  sectionPill: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    backgroundColor: C.mint,
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  sectionPillText: { color: C.greenDark, fontSize: 11, fontWeight: "800" },
  zoomHint: { color: C.muted, fontSize: 10 },

  videoWrap: { borderRadius: 14, overflow: "hidden", backgroundColor: "#091817" },
  videoBox: { width: "100%", height: 250 },
  flashImageWrap: { borderRadius: 14, overflow: "hidden", backgroundColor: "#0D1E1B" },
  flashImage: { width: "100%", height: 265 },

  bannersSection: { gap: 9 },
  bannerSlide: {
    width: BANNER_WIDTH,
    height: 260,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "#EAF1ED",
    borderWidth: 1,
    borderColor: C.line,
  },
  bannerImage: { width: "100%", height: "100%" },
  dotsRow: { flexDirection: "row-reverse", justifyContent: "center", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#CBD8D2" },
  dotActive: { width: 18 },

  builtInPoster: {
    backgroundColor: C.white,
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 18,
    alignItems: "center",
    gap: 8,
  },
  posterIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  posterTitle: { color: C.ink, fontSize: 16, fontWeight: "800", textAlign: "center" },
  posterSub: { color: C.muted, fontSize: 12, lineHeight: 19, textAlign: "center" },
  posterBody: {
    width: "100%",
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: C.line,
    color: C.ink,
    fontSize: 13.5,
    lineHeight: 23,
    textAlign: "right",
  },

  fullDescText: { color: C.ink, fontSize: 13, lineHeight: 22, textAlign: "right" },

  promoBox: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#F1FAF6",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: C.green,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  promoCopy: { flex: 1, gap: 2 },
  promoLabel: { color: C.muted, fontSize: 10, fontWeight: "700", textAlign: "right" },
  promoValue: { color: C.greenDark, fontSize: 18, fontWeight: "800", textAlign: "right", letterSpacing: 1.2 },
  promoAction: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 5,
    backgroundColor: C.white,
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: "#CBE3D7",
  },
  promoActionText: { color: C.greenDark, fontSize: 11, fontWeight: "800" },

  actionsBox: { gap: 10, marginTop: 2 },
  primaryCta: {
    minHeight: 48,
    borderRadius: 15,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryCtaText: { color: C.white, fontSize: 14, fontWeight: "800" },
  contactRow: { flexDirection: "row-reverse", gap: 10 },
  waBtn: {
    flex: 1,
    minHeight: 45,
    borderRadius: 14,
    backgroundColor: "#16A34A",
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  callBtn: {
    flex: 1,
    minHeight: 45,
    borderRadius: 14,
    backgroundColor: C.mint,
    borderWidth: 1,
    borderColor: "#BFE0D0",
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  contactBtnText: { color: C.white, fontSize: 13, fontWeight: "800" },
  callBtnText: { color: C.greenDark, fontSize: 13, fontWeight: "800" },
  infoNote: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
    backgroundColor: C.mint,
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  infoNoteText: { flex: 1, color: C.greenDark, fontSize: 11, lineHeight: 17, textAlign: "right" },
  pressed: { opacity: 0.9, transform: [{ scale: 0.99 }] },

  zoomBackdrop: {
    flex: 1,
    backgroundColor: "rgba(5, 16, 14, 0.94)",
    justifyContent: "center",
    alignItems: "center",
  },
  zoomCloseBtn: {
    position: "absolute",
    top: 46,
    right: 18,
    zIndex: 5,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#FFFFFF24",
    alignItems: "center",
    justifyContent: "center",
  },
  zoomImage: { width: "100%", height: "80%" },
});
