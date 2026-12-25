import { useEffect, useMemo, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Image } from "expo-image";
import type { AdBannerItem } from "@/shared/app-control";

type Props = {
  ads: AdBannerItem[];
  placement: "top" | "bottom";
  onPressAd?: (ad: AdBannerItem) => void;
};

export function AdBanner({ ads, placement, onPressAd }: Props) {
  const activeAds = useMemo(
    () => ads.filter((ad) => ad.isActive && ad.placement === placement),
    [ads, placement],
  );
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (activeAds.length <= 1) return;
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % activeAds.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [activeAds.length]);

  if (activeAds.length === 0) return null;

  const current = activeAds[index % activeAds.length] ?? activeAds[0];
  const handlePress = () => {
    onPressAd?.(current);
    if (current.targetUrl) {
      void Linking.openURL(current.targetUrl).catch(() => undefined);
    }
  };

  return (
    <View style={s.wrap}>
      <Pressable
        onPress={handlePress}
        style={({ pressed }) => [
          s.card,
          { backgroundColor: current.accentColor || "#0F5C4E" },
          pressed && s.pressed,
        ]}
      >
        <View style={s.glow} />
        <View style={s.row}>
          <View style={s.ctaPill}>
            <MaterialCommunityIcons
              name={current.targetUrl ? "open-in-new" : "bullhorn-outline"}
              size={13}
              color="#0F463B"
            />
            <Text style={s.ctaText} numberOfLines={1}>{current.ctaText || "تفاصيل"}</Text>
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

          {current.imageUrl ? (
            <Image source={{ uri: current.imageUrl }} style={s.thumb} contentFit="cover" />
          ) : (
            <View style={s.iconBox}>
              <MaterialCommunityIcons name="bullhorn-variant-outline" size={20} color="#FFFFFF" />
            </View>
          )}
        </View>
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
  pressed: { opacity: 0.9, transform: [{ scale: 0.99 }] },
  glow: {
    position: "absolute",
    width: 110,
    height: 110,
    borderRadius: 60,
    backgroundColor: "#FFFFFF14",
    top: -55,
    left: -25,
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
  dots: { flexDirection: "row-reverse", justifyContent: "center", gap: 5 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#C5D5CD" },
  dotActive: { width: 14, backgroundColor: "#15866D" },
});
