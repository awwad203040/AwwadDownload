import { useEffect, useMemo, useState } from "react";
import { Animated, Easing, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { DEFAULT_ADVERTISER_WHATSAPP, normalizeWhatsAppDigits, type AdBannerItem } from "@/shared/app-control";

type Props = {
  ads: AdBannerItem[];
  placement: "top" | "bottom";
  onPressAd?: (ad: AdBannerItem) => void;
};

export function AdBanner({ ads, placement, onPressAd }: Props) {
  const router = useRouter();
  const activeAds = useMemo(
    () => ads.filter((ad) => ad.isActive && ad.placement === placement),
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

  if (!current) return null;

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
              size={13}
              color="#0F463B"
            />
            <Text style={s.ctaText} numberOfLines={1}>{current.ctaText || "عرض الإعلان"}</Text>
          </View>

          <View style={s.copy}>
            <View style={s.badgeRow}>
              <View style={s.badge}>
                <Text style={s.badgeText}>{current.badgeText || "إعلان"}</Text>
              </View>
              <Text style={s.title} numberOfLines={1}>{current.title}</Text>
            </View>
            {!!current.subtitle && (
              <Text style={s.subtitle} numberOfLines={1}>{current.subtitle}</Text>
            )}
          </View>

          {thumbUri ? (
            <Image source={{ uri: thumbUri }} style={s.thumb} contentFit="cover" />
          ) : (
            <View style={s.iconBox}>
              <MaterialCommunityIcons
                name={current.flashStyle === "none" ? "bullhorn-variant-outline" : "flash"}
                size={20}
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
            <MaterialCommunityIcons name="whatsapp" size={14} color="#86EFAC" />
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
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 5 },
  card: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    overflow: "hidden",
    shadowColor: "#0B2922",
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  neonBorder: {
    borderWidth: 1.5,
    borderColor: "#FEF08A88",
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.99 }] },
  glow: {
    position: "absolute",
    width: 110,
    height: 110,
    borderRadius: 60,
    backgroundColor: "#FFFFFF33",
    top: -55,
    left: -25,
  },
  flashSweep: {
    position: "absolute",
    width: 34,
    height: 140,
    top: -35,
    left: 0,
    backgroundColor: "#FFFFFF1F",
  },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "#FFFFFF22",
    alignItems: "center",
    justifyContent: "center",
  },
  thumb: { width: 42, height: 42, borderRadius: 11, backgroundColor: "#FFFFFF24" },
  copy: { flex: 1, gap: 3 },
  badgeRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
  badge: {
    backgroundColor: "#FFFFFF24",
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeText: { color: "#ECFDF5", fontSize: 9, fontWeight: "800" },
  title: { flex: 1, color: "#FFFFFF", fontSize: 12, fontWeight: "800", textAlign: "right" },
  subtitle: { color: "#D9EFE7", fontSize: 10, textAlign: "right" },
  ctaPill: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  ctaText: { color: "#0F463B", fontSize: 10, fontWeight: "800" },
  waBar: {
    marginTop: 8,
    paddingTop: 7,
    borderTopWidth: 1,
    borderTopColor: "#FFFFFF24",
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
  },
  waBarText: { flex: 1, color: "#ECFDF5", fontSize: 11, fontWeight: "700", textAlign: "right" },
  waChip: {
    backgroundColor: "#16A34A",
    borderRadius: 9,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  waChipText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800" },
  dots: { flexDirection: "row-reverse", justifyContent: "center", gap: 5 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#C5D5CD" },
  dotActive: { width: 14, backgroundColor: "#15866D" },
});
