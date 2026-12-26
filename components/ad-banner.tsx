import { useEffect, useMemo, useState } from "react";
import { Animated, Easing, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { getControlApiBaseUrl } from "@/lib/app-control";
import {
  DEFAULT_ADVERTISER_WHATSAPP,
  isAdCurrentlyVisible,
  normalizeWhatsAppDigits,
  type AdBannerItem,
} from "@/shared/app-control";

async function openSubmitAdPage() {
  const url = `${getControlApiBaseUrl()}/submit-ad`;
  try {
    await WebBrowser.openBrowserAsync(url, {
      toolbarColor: "#0F5C4E",
      controlsColor: "#FFFFFF",
      showTitle: true,
    });
  } catch {
    await Linking.openURL(url).catch(() => undefined);
  }
}

type Props = {
  ads: AdBannerItem[];
  placement: "top" | "bottom";
  onPressAd?: (ad: AdBannerItem) => void;
  showSubmitButton?: boolean;
};

export function AdBanner({ ads, placement, onPressAd, showSubmitButton = false }: Props) {
  const router = useRouter();
  const activeAds = useMemo(
    () => ads.filter((ad) => isAdCurrentlyVisible(ad) && ad.placement === placement),
    [ads, placement],
  );
  const [index, setIndex] = useState(0);
  const [flashAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (activeAds.length <= 1) return;
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % activeAds.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [activeAds.length]);

  const current = activeAds.length > 0 ? (activeAds[index % activeAds.length] ?? activeAds[0]) : undefined;

  useEffect(() => {
    if (!current || current.flashStyle === "none") {
      flashAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(flashAnim, {
          toValue: 1,
          duration: current.flashStyle === "ticker" ? 900 : 1200,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(flashAnim, {
          toValue: 0,
          duration: current.flashStyle === "ticker" ? 900 : 1200,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [current, flashAnim]);

  if (!current) {
    if (!showSubmitButton) return null;
    return (
      <View style={s.wrap}>
        <Pressable
          onPress={() => void openSubmitAdPage()}
          style={({ pressed }) => [s.submitAdBtn, pressed && s.pressed]}
        >
          <MaterialCommunityIcons name="bullhorn-outline" size={16} color="#0F6656" />
          <Text style={s.submitAdBtnText}>أضف إعلانك هنا (نص / بنر / صورة / فيديو)</Text>
          <MaterialCommunityIcons name="chevron-left" size={16} color="#0F6656" />
        </Pressable>
      </View>
    );
  }

  const hasBackPageContent =
    current.openMode !== "direct" ||
    !!current.fullDescription ||
    (current.banners && current.banners.length > 0) ||
    !!current.flashMediaUrl;

  const waPhone = current.contactPhone || (current.id === "ad-default-promo" ? DEFAULT_ADVERTISER_WHATSAPP : "");
  const waDigits = waPhone ? normalizeWhatsAppDigits(waPhone) : "";

  const handlePress = () => {
    onPressAd?.(current);
    if (current.openMode === "direct" && current.targetUrl) {
      void Linking.openURL(current.targetUrl).catch(() => undefined);
      return;
    }
    router.push({ pathname: "/ad-view", params: { id: current.id } } as never);
  };

  const handlePressWhatsApp = (e: { stopPropagation?: () => void }) => {
    e.stopPropagation?.();
    if (!waDigits) return;
    onPressAd?.(current);
    const msg = encodeURIComponent(`مرحبًا، أتواصل بخصوص الإعلان: ${current.title}`);
    void Linking.openURL(`https://wa.me/${waDigits}?text=${msg}`).catch(() => undefined);
  };

  const thumbUri = current.imageUrl || current.banners?.[0] || "";
  const glowOpacity = flashAnim.interpolate({
    inputRange: [0, 1],
    outputRange: current.flashStyle === "neon" ? [0.15, 0.5] : [0.08, 0.28],
  });
  const sweepTranslate = flashAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-140, 260],
  });

  return (
    <View style={s.wrap}>
      <Pressable
        onPress={handlePress}
        style={({ pressed }) => [
          s.card,
          { backgroundColor: current.accentColor || "#0F5C4E" },
          current.flashStyle === "neon" && s.neonBorder,
          pressed && s.pressed,
        ]}
      >
        <Animated.View style={[s.glow, { opacity: glowOpacity }]} />
        {current.flashStyle !== "none" && (
          <Animated.View
            pointerEvents="none"
            style={[s.flashSweep, { transform: [{ translateX: sweepTranslate }, { rotate: "18deg" }] }]}
          />
        )}
        {!!thumbUri && (
          <View style={s.bannerImageWrap}>
            <Image source={{ uri: thumbUri }} style={s.bannerImage} contentFit="cover" />
          </View>
        )}

        <View style={s.row}>
          <View style={s.ctaPill}>
            <MaterialCommunityIcons
              name={
                current.openMode === "direct" && current.targetUrl
                  ? "open-in-new"
                  : current.flashMediaUrl
                    ? "play-circle-outline"
                    : hasBackPageContent
                      ? "lightning-bolt"
                      : "bullhorn-outline"
              }
              size={14}
              color="#0F463B"
            />
            <Text style={s.ctaText} numberOfLines={1}>{current.ctaText || "عرض الإعلان"}</Text>
          </View>

          <View style={s.copy}>
            <View style={s.badgeRow}>
              <View style={s.badge}>
                <Text style={s.badgeText}>{current.badgeText || "إعلان"}</Text>
              </View>
              <Text style={s.title} numberOfLines={2}>{current.title}</Text>
            </View>
            {!!current.subtitle && (
              <Text style={s.subtitle} numberOfLines={2}>{current.subtitle}</Text>
            )}
          </View>

          {!thumbUri && (
            <View style={s.iconBox}>
              <MaterialCommunityIcons
                name={current.flashStyle === "none" ? "bullhorn-variant-outline" : "flash"}
                size={24}
                color="#FFFFFF"
              />
            </View>
          )}
        </View>

        {!!waDigits && (
          <Pressable
            onPress={handlePressWhatsApp}
            hitSlop={4}
            style={({ pressed }) => [s.waBar, pressed && s.pressed]}
          >
            <MaterialCommunityIcons name="whatsapp" size={16} color="#86EFAC" />
            <Text style={s.waBarText} numberOfLines={1}>
              واتساب للتواصل والإعلان: {waPhone}
            </Text>
            <View style={s.waChip}>
              <Text style={s.waChipText}>مراسلة</Text>
            </View>
          </Pressable>
        )}
      </Pressable>

      {activeAds.length > 1 && (
        <View style={s.dots}>
          {activeAds.map((ad, i) => (
            <Pressable
              key={ad.id}
              onPress={() => setIndex(i)}
              hitSlop={6}
              style={[s.dot, i === index % activeAds.length && s.dotActive]}
            />
          ))}
        </View>
      )}

      {showSubmitButton && (
        <Pressable
          onPress={() => void openSubmitAdPage()}
          style={({ pressed }) => [s.submitAdBtn, pressed && s.pressed]}
        >
          <MaterialCommunityIcons name="plus-circle-outline" size={16} color="#0F6656" />
          <Text style={s.submitAdBtnText}>أضف إعلانك هنا (نص / بنر / صورة / فيديو)</Text>
          <MaterialCommunityIcons name="chevron-left" size={16} color="#0F6656" />
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 6 },
  card: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
    minHeight: 118,
    justifyContent: "space-between",
    overflow: "hidden",
    shadowColor: "#0B2922",
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  neonBorder: {
    borderWidth: 1.5,
    borderColor: "#FEF08A99",
  },
  pressed: { opacity: 0.92, transform: [{ scale: 0.99 }] },
  glow: {
    position: "absolute",
    width: 140,
    height: 140,
    borderRadius: 75,
    backgroundColor: "#FFFFFF33",
    top: -65,
    left: -30,
  },
  flashSweep: {
    position: "absolute",
    width: 38,
    height: 220,
    top: -45,
    left: 0,
    backgroundColor: "#FFFFFF1F",
  },
  bannerImageWrap: {
    width: "100%",
    height: 112,
    borderRadius: 12,
    overflow: "hidden",
    marginBottom: 10,
    backgroundColor: "#FFFFFF20",
  },
  bannerImage: {
    width: "100%",
    height: "100%",
  },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 11 },
  iconBox: {
    width: 50,
    height: 50,
    borderRadius: 14,
    backgroundColor: "#FFFFFF24",
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, gap: 4 },
  badgeRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
  badge: {
    backgroundColor: "#FFFFFF28",
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  badgeText: { color: "#ECFDF5", fontSize: 10, fontWeight: "800" },
  title: { flex: 1, color: "#FFFFFF", fontSize: 14.5, lineHeight: 20, fontWeight: "800", textAlign: "right" },
  subtitle: { color: "#DDF2EA", fontSize: 11.5, lineHeight: 16, textAlign: "right" },
  ctaPill: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  ctaText: { color: "#0F463B", fontSize: 11, fontWeight: "800" },
  waBar: {
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: "#FFFFFF28",
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 7,
  },
  waBarText: { flex: 1, color: "#ECFDF5", fontSize: 12, fontWeight: "700", textAlign: "right" },
  waChip: {
    backgroundColor: "#16A34A",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4.5,
  },
  waChipText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" },
  dots: { flexDirection: "row-reverse", justifyContent: "center", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#C5D5CD" },
  dotActive: { width: 18, backgroundColor: "#15866D" },
  submitAdBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#E8F5EF",
    borderWidth: 1,
    borderColor: "#B7DFCE",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  submitAdBtnText: {
    flex: 1,
    color: "#0F6656",
    fontSize: 11.5,
    fontWeight: "800",
    textAlign: "center",
  },
});
