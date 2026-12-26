import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Easing,
  type GestureResponderEvent,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { getControlApiBaseUrl } from "@/lib/app-control";
import {
  adContentTypeLabel,
  carouselActiveAdIndex,
  cleanWhatsAppDisplayPhone,
  DEFAULT_ADVERTISER_WHATSAPP,
  isAdCurrentlyVisible,
  isVideoMediaUrl,
  normalizeWhatsAppDigits,
  recenterInfiniteCarouselSlot,
  stepCarouselLeftToRight,
  stepCarouselRightToLeft,
  type AdBannerItem,
} from "@/shared/app-control";

const CARD_GAP = 10;
const AUTO_SLIDE_MS = 3000;
const FIRST_GLIDE_MS = 3000;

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
  const count = activeAds.length;
  const adsSignature = useMemo(() => activeAds.map((a) => a.id).join("|"), [activeAds]);

  const [containerWidth, setContainerWidth] = useState(() =>
    Math.max(260, Dimensions.get("window").width - 28),
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [flashAnim] = useState(() => new Animated.Value(0));
  const [translateX] = useState(() => new Animated.Value(0));

  const isMulti = count > 1;
  const cardWidth = isMulti
    ? Math.max(220, Math.round(containerWidth * 0.9))
    : Math.max(220, containerWidth);
  const step = cardWidth + CARD_GAP;

  const loopedAds = useMemo(
    () => (isMulti ? [...activeAds, ...activeAds, ...activeAds] : activeAds),
    [activeAds, isMulti],
  );

  // Refs for gesture handlers & timers (updated inside effects/handlers to satisfy React Compiler)
  const slotRef = useRef(0);
  const baseOffsetRef = useRef(0);
  const dragStartXRef = useRef(0);
  const touchOriginRef = useRef({ x: 0, y: 0, t: 0 });
  const isDraggingRef = useRef(false);
  const pauseUntilRef = useRef(0);
  const countRef = useRef(count);
  const stepRef = useRef(step);

  useEffect(() => {
    countRef.current = count;
    stepRef.current = step;
  }, [count, step]);

  // Subtle flash sweep animation on cards
  useEffect(() => {
    if (count === 0) {
      flashAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(flashAnim, {
          toValue: 1,
          duration: 1200,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(flashAnim, {
          toValue: 0,
          duration: 1200,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [count, flashAnim]);

  // Initialize / re-align carousel at middle block whenever ad list or width changes
  useEffect(() => {
    if (!isMulti || step <= 0) {
      slotRef.current = 0;
      baseOffsetRef.current = 0;
      translateX.setValue(0);
      return;
    }
    const startSlot = count;
    slotRef.current = startSlot;
    baseOffsetRef.current = -(startSlot * step);
    translateX.setValue(baseOffsetRef.current);
    const frame = requestAnimationFrame(() => {
      setActiveIndex(0);
    });
    return () => cancelAnimationFrame(frame);
  }, [adsSignature, count, isMulti, step, translateX]);

  const animateToSlot = useCallback(
    (nextSlot: number, userInitiated = false) => {
      const n = countRef.current;
      const st = stepRef.current;
      if (n <= 1 || st <= 0) return;
      if (userInitiated) {
        pauseUntilRef.current = Date.now() + AUTO_SLIDE_MS;
      }
      slotRef.current = nextSlot;
      setActiveIndex(carouselActiveAdIndex(nextSlot, n));
      const targetX = -(nextSlot * st);
      baseOffsetRef.current = targetX;
      Animated.timing(translateX, {
        toValue: targetX,
        duration: userInitiated ? 360 : 480,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished || isDraggingRef.current) return;
        const recentered = recenterInfiniteCarouselSlot(nextSlot, n);
        if (recentered !== nextSlot) {
          slotRef.current = recentered;
          const centeredX = -(recentered * st);
          baseOffsetRef.current = centeredX;
          translateX.setValue(centeredX);
        }
      });
    },
    [translateX],
  );

  const animateToSlotRef = useRef(animateToSlot);
  useEffect(() => {
    animateToSlotRef.current = animateToSlot;
  }, [animateToSlot]);

  // Move smoothly every 3 seconds from Left -> Right
  useEffect(() => {
    if (!isMulti) return;
    let intervalTimer: ReturnType<typeof setInterval> | null = null;
    const stepRightward = () => {
      if (isDraggingRef.current) return;
      if (Date.now() < pauseUntilRef.current) return;
      const n = countRef.current;
      const st = stepRef.current;
      const recentered = recenterInfiniteCarouselSlot(slotRef.current, n);
      if (recentered !== slotRef.current && st > 0) {
        slotRef.current = recentered;
        const centeredX = -(recentered * st);
        baseOffsetRef.current = centeredX;
        translateX.setValue(centeredX);
      }
      animateToSlotRef.current(stepCarouselLeftToRight(slotRef.current, n), false);
    };
    const firstTimer = setTimeout(() => {
      stepRightward();
      intervalTimer = setInterval(stepRightward, AUTO_SLIDE_MS);
    }, FIRST_GLIDE_MS);

    return () => {
      clearTimeout(firstTimer);
      if (intervalTimer) clearInterval(intervalTimer);
    };
  }, [adsSignature, isMulti, translateX]);

  const handleStartCapture = useCallback((e: GestureResponderEvent) => {
    touchOriginRef.current = {
      x: e.nativeEvent.pageX,
      y: e.nativeEvent.pageY,
      t: Date.now(),
    };
    return false;
  }, []);

  const shouldSetHorizontalPan = useCallback(
    (e: GestureResponderEvent) => {
      if (!isMulti) return false;
      const dx = e.nativeEvent.pageX - touchOriginRef.current.x;
      const dy = e.nativeEvent.pageY - touchOriginRef.current.y;
      return Math.abs(dx) > 5 && Math.abs(dx) >= Math.abs(dy);
    },
    [isMulti],
  );

  const handlePanGrant = useCallback(() => {
    isDraggingRef.current = true;
    pauseUntilRef.current = Date.now() + 6000;
    const n = countRef.current;
    const st = stepRef.current;
    dragStartXRef.current = baseOffsetRef.current;
    translateX.stopAnimation((val) => {
      let currentVal = Number.isFinite(val) ? val : baseOffsetRef.current;
      const recentered = recenterInfiniteCarouselSlot(slotRef.current, n);
      if (recentered !== slotRef.current && st > 0) {
        const deltaX = -((recentered - slotRef.current) * st);
        slotRef.current = recentered;
        currentVal += deltaX;
        baseOffsetRef.current = -(recentered * st);
        translateX.setValue(currentVal);
      }
      dragStartXRef.current = currentVal;
    });
  }, [translateX]);

  const handlePanMove = useCallback(
    (e: GestureResponderEvent) => {
      const dx = e.nativeEvent.pageX - touchOriginRef.current.x;
      translateX.setValue(dragStartXRef.current + dx);
    },
    [translateX],
  );

  const handlePanRelease = useCallback(
    (e: GestureResponderEvent) => {
      isDraggingRef.current = false;
      const dx = e.nativeEvent.pageX - touchOriginRef.current.x;
      const dt = Math.max(16, Date.now() - touchOriginRef.current.t);
      const vx = dx / dt; // px per ms
      const threshold = Math.min(34, cardWidth * 0.12);
      if (dx > threshold || vx > 0.18) {
        animateToSlot(stepCarouselLeftToRight(slotRef.current, count), true);
      } else if (dx < -threshold || vx < -0.18) {
        animateToSlot(stepCarouselRightToLeft(slotRef.current, count), true);
      } else {
        animateToSlot(slotRef.current, true);
      }
    },
    [animateToSlot, cardWidth, count],
  );

  const handlePanTerminate = useCallback(() => {
    isDraggingRef.current = false;
    animateToSlot(slotRef.current, true);
  }, [animateToSlot]);

  const goLeft = useCallback(() => {
    animateToSlot(stepCarouselRightToLeft(slotRef.current, countRef.current), true);
  }, [animateToSlot]);

  const goRight = useCallback(() => {
    animateToSlot(stepCarouselLeftToRight(slotRef.current, countRef.current), true);
  }, [animateToSlot]);

  const selectDot = useCallback(
    (targetIdx: number) => {
      animateToSlot(countRef.current + targetIdx, true);
    },
    [animateToSlot],
  );

  if (count === 0) {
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

  const safeActiveIndex = count > 0 ? activeIndex % count : 0;

  const handlePressAd = (ad: AdBannerItem) => {
    onPressAd?.(ad);
    if (ad.openMode === "direct" && ad.targetUrl) {
      void Linking.openURL(ad.targetUrl).catch(() => undefined);
      return;
    }
    router.push({ pathname: "/ad-view", params: { id: ad.id } } as never);
  };

  const handlePressWhatsApp = (ad: AdBannerItem, e: { stopPropagation?: () => void }) => {
    e.stopPropagation?.();
    const waPhone = cleanWhatsAppDisplayPhone(ad.contactPhone || DEFAULT_ADVERTISER_WHATSAPP);
    const waDigits = waPhone ? normalizeWhatsAppDigits(waPhone) : "";
    if (!waDigits) return;
    onPressAd?.(ad);
    const msg = encodeURIComponent(`مرحبًا، أتواصل بخصوص الإعلان: ${ad.title}`);
    void Linking.openURL(`https://wa.me/${waDigits}?text=${msg}`).catch(() => undefined);
  };

  const glowOpacity = flashAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.08, 0.3],
  });
  const sweepTranslate = flashAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-140, 260],
  });

  const renderAdCard = (ad: AdBannerItem, key: string, widthPx: number) => {
    const thumbUri = ad.imageUrl || ad.banners?.[0] || "";
    const hasFlashMedia = !!ad.flashMediaUrl;
    const flashIsVideo = hasFlashMedia && (ad.adType === "video" || isVideoMediaUrl(ad.flashMediaUrl));
    const displayThumb = thumbUri || (!flashIsVideo && hasFlashMedia ? ad.flashMediaUrl : "");
    const bannerCount = ad.banners?.length || (ad.imageUrl ? 1 : 0);
    const typeText = ad.badgeText || (ad.adType ? adContentTypeLabel(ad.adType) : "إعلان");
    const waPhone = cleanWhatsAppDisplayPhone(ad.contactPhone || DEFAULT_ADVERTISER_WHATSAPP);
    const waDigits = waPhone ? normalizeWhatsAppDigits(waPhone) : "";
    const hasBackPageContent =
      ad.openMode !== "direct" || !!ad.fullDescription || bannerCount > 0 || hasFlashMedia;

    return (
      <View key={key} style={[s.slideWrap, { width: widthPx }]}>
        <Pressable
          onPress={() => handlePressAd(ad)}
          style={({ pressed }) => [
            s.card,
            { backgroundColor: ad.accentColor || "#0F5C4E" },
            ad.flashStyle === "neon" && s.neonBorder,
            pressed && s.pressed,
          ]}
        >
          <Animated.View pointerEvents="none" style={[s.glow, { opacity: glowOpacity }]} />
          {ad.flashStyle !== "none" && (
            <Animated.View
              pointerEvents="none"
              style={[s.flashSweep, { transform: [{ translateX: sweepTranslate }, { rotate: "18deg" }] }]}
            />
          )}

          {!!displayThumb ? (
            <View style={s.bannerImageWrap}>
              <Image source={{ uri: displayThumb }} style={s.bannerImage} contentFit="cover" />
              {bannerCount > 1 && (
                <View style={s.mediaTag}>
                  <MaterialCommunityIcons name="image-multiple-outline" size={11} color="#FFFFFF" />
                  <Text style={s.mediaTagText}>{bannerCount} صور</Text>
                </View>
              )}
              {flashIsVideo && (
                <View style={[s.mediaTag, { left: 8, right: undefined }]}>
                  <MaterialCommunityIcons name="play-circle-outline" size={11} color="#FFFFFF" />
                  <Text style={s.mediaTagText}>فيديو</Text>
                </View>
              )}
            </View>
          ) : flashIsVideo ? (
            <View style={s.videoThumbWrap}>
              <View style={s.videoPlayCircle}>
                <MaterialCommunityIcons name="play" size={24} color="#FFFFFF" />
              </View>
              <Text style={s.videoThumbText}>فيديو إعلاني — اضغط للمشاهدة بالكامل</Text>
            </View>
          ) : null}

          <View style={s.row}>
            <View style={s.ctaPill}>
              <MaterialCommunityIcons
                name={
                  ad.openMode === "direct" && ad.targetUrl
                    ? "open-in-new"
                    : flashIsVideo
                      ? "play-circle-outline"
                      : hasBackPageContent
                        ? "fullscreen"
                        : "bullhorn-outline"
                }
                size={14}
                color="#0F463B"
              />
              <Text style={s.ctaText} numberOfLines={1}>{ad.ctaText || "عرض الإعلان"}</Text>
            </View>

            <View style={s.copy}>
              <View style={s.badgeRow}>
                <View style={s.badge}>
                  <Text style={s.badgeText}>{typeText}</Text>
                </View>
                <Text style={s.title} numberOfLines={2}>{ad.title}</Text>
              </View>
              {!!ad.subtitle && (
                <Text style={s.subtitle} numberOfLines={2}>{ad.subtitle}</Text>
              )}
            </View>

            {!displayThumb && !flashIsVideo && (
              <View style={s.iconBox}>
                <MaterialCommunityIcons
                  name={ad.flashStyle === "none" ? "bullhorn-variant-outline" : "flash"}
                  size={24}
                  color="#FFFFFF"
                />
              </View>
            )}
          </View>

          {!!waDigits && (
            <Pressable
              onPress={(e) => handlePressWhatsApp(ad, e)}
              hitSlop={4}
              style={({ pressed }) => [s.waBar, pressed && s.pressed]}
            >
              <MaterialCommunityIcons name="whatsapp" size={17} color="#86EFAC" />
              <View style={s.waTextWrap}>
                <Text style={s.waLabel}>التواصل عبر واتساب</Text>
                <View style={s.waNumPill}>
                  <Text style={s.waNumberText} selectable>
                    {waPhone}
                  </Text>
                </View>
              </View>
              <View style={s.waChip}>
                <Text style={s.waChipText}>مراسلة</Text>
              </View>
            </Pressable>
          )}
        </Pressable>
      </View>
    );
  };

  return (
    <View
      style={s.wrap}
      onLayout={(e) => {
        const w = Math.floor(e.nativeEvent.layout.width);
        if (w > 180 && Math.abs(w - containerWidth) > 2) {
          setContainerWidth(w);
        }
      }}
    >
      {isMulti ? (
        <View
          style={[s.viewport, { width: containerWidth }]}
          onStartShouldSetResponderCapture={handleStartCapture}
          onMoveShouldSetResponder={shouldSetHorizontalPan}
          onMoveShouldSetResponderCapture={shouldSetHorizontalPan}
          onResponderTerminationRequest={() => false}
          onResponderGrant={handlePanGrant}
          onResponderMove={handlePanMove}
          onResponderRelease={handlePanRelease}
          onResponderTerminate={handlePanTerminate}
        >
          <Animated.View
            style={[
              s.track,
              {
                width: loopedAds.length * step,
                transform: [{ translateX }],
              },
            ]}
          >
            {loopedAds.map((ad, idx) => renderAdCard(ad, `${ad.id}-${idx}`, cardWidth))}
          </Animated.View>
        </View>
      ) : (
        renderAdCard(activeAds[0], activeAds[0].id, cardWidth)
      )}

      {isMulti && (
        <View style={s.controlsBar}>
          <Pressable onPress={goRight} hitSlop={6} style={({ pressed }) => [s.navBtn, pressed && s.pressed]}>
            <MaterialCommunityIcons name="chevron-right" size={16} color="#0F6656" />
          </Pressable>

          <View style={s.dots}>
            {activeAds.map((ad, i) => (
              <Pressable
                key={ad.id}
                onPress={() => selectDot(i)}
                hitSlop={6}
                style={[s.dot, i === safeActiveIndex && s.dotActive]}
              />
            ))}
          </View>

          <Text style={s.counterText}>
            {safeActiveIndex + 1} / {count}
          </Text>

          <Pressable onPress={goLeft} hitSlop={6} style={({ pressed }) => [s.navBtn, pressed && s.pressed]}>
            <MaterialCommunityIcons name="chevron-left" size={16} color="#0F6656" />
          </Pressable>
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
  viewport: {
    overflow: "hidden",
    direction: "ltr",
  },
  track: {
    flexDirection: "row",
    direction: "ltr",
    gap: CARD_GAP,
    alignItems: "stretch",
  },
  slideWrap: {
    direction: "rtl",
  },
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
    direction: "rtl",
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
    position: "relative",
  },
  bannerImage: {
    width: "100%",
    height: "100%",
  },
  mediaTag: {
    position: "absolute",
    top: 7,
    right: 7,
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(9, 24, 21, 0.72)",
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  mediaTagText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800" },
  videoThumbWrap: {
    width: "100%",
    height: 104,
    borderRadius: 12,
    marginBottom: 10,
    backgroundColor: "rgba(8, 22, 19, 0.52)",
    borderWidth: 1,
    borderColor: "#FFFFFF28",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  videoPlayCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(21, 134, 109, 0.92)",
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: 2,
  },
  videoThumbText: { color: "#ECFDF5", fontSize: 11, fontWeight: "800" },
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
    gap: 8,
  },
  waTextWrap: {
    flex: 1,
    flexDirection: "row-reverse",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  waLabel: {
    color: "#ECFDF5",
    fontSize: 11.5,
    fontWeight: "800",
    textAlign: "right",
  },
  waNumPill: {
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  waNumberText: {
    color: "#0F463B",
    fontSize: 12.5,
    fontWeight: "900",
    writingDirection: "ltr",
    letterSpacing: 0.4,
  },
  waChip: {
    backgroundColor: "#16A34A",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4.5,
  },
  waChipText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" },
  controlsBar: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 2,
  },
  navBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#E8F5EF",
    borderWidth: 1,
    borderColor: "#B7DFCE",
    alignItems: "center",
    justifyContent: "center",
  },
  dots: { flexDirection: "row-reverse", justifyContent: "center", alignItems: "center", gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#C5D5CD" },
  dotActive: { width: 18, backgroundColor: "#15866D" },
  counterText: {
    color: "#4F6B64",
    fontSize: 10.5,
    fontWeight: "800",
  },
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
