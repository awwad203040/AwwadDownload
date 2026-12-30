import "@/global.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, type ErrorBoundaryProps } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ShareIntentProvider } from "expo-share-intent";
import * as Updates from "expo-updates";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";
import { AppState, Platform, Pressable, ScrollView, Text, View } from "react-native";
import "@/lib/_core/nativewind-pressable";
import { isAdminEdition } from "@/lib/app-edition";
import { stageAvailableUpdateSilently } from "@/lib/app-update";
import { ThemeProvider } from "@/lib/theme-provider";
import {
  SafeAreaFrameContext,
  SafeAreaInsetsContext,
  SafeAreaProvider,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import type { EdgeInsets, Metrics, Rect } from "react-native-safe-area-context";

import { trpc, createTRPCClient } from "@/lib/trpc";
import { initManusRuntime, subscribeSafeAreaInsets } from "@/lib/_core/manus-runtime";

const DEFAULT_WEB_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const DEFAULT_WEB_FRAME: Rect = { x: 0, y: 0, width: 0, height: 0 };

export const unstable_settings = {
  anchor: "(tabs)",
};

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    const msg = String(error?.message || "Unknown error").slice(0, 300);
    void fetch("https://awwad-download-api-546679920648.europe-west2.run.app/api/client-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tag: "error-boundary", step: "render", msg }),
    }).catch(() => undefined);
  }, [error]);

  const handleRetryOrUpdate = async () => {
    if (recovering) return;
    setRecovering(true);
    try {
      if (Platform.OS !== "web" && Updates.isEnabled) {
        const check = await Updates.checkForUpdateAsync();
        if (check.isAvailable) {
          const fetched = await Updates.fetchUpdateAsync();
          if (fetched.isNew) {
            await Updates.reloadAsync();
            return;
          }
        }
      }
    } catch {
      // Fall back to standard boundary retry if offline
    } finally {
      setRecovering(false);
    }
    retry();
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#0f172a", justifyContent: "center", padding: 24 }}>
      <Text style={{ color: "#f8fafc", fontSize: 20, fontWeight: "700", textAlign: "right", marginBottom: 12 }}>
        حدث خطأ غير متوقع في التطبيق
      </Text>
      <ScrollView style={{ maxHeight: 200, backgroundColor: "#1e293b", borderRadius: 12, padding: 12, marginBottom: 16 }}>
        <Text style={{ color: "#fca5a5", fontSize: 13 }}>{error?.message || "Unknown error"}</Text>
      </ScrollView>
      <Pressable
        onPress={() => void handleRetryOrUpdate()}
        disabled={recovering}
        style={{ backgroundColor: "#2563eb", borderRadius: 12, paddingVertical: 14, alignItems: "center", opacity: recovering ? 0.7 : 1 }}
      >
        <Text style={{ color: "#ffffff", fontSize: 16, fontWeight: "700" }}>
          {recovering ? "جارٍ فحص التحديث..." : "إعادة المحاولة"}
        </Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  const initialInsets = initialWindowMetrics?.insets ?? DEFAULT_WEB_INSETS;
  const initialFrame = initialWindowMetrics?.frame ?? DEFAULT_WEB_FRAME;

  const [insets, setInsets] = useState<EdgeInsets>(initialInsets);
  const [frame, setFrame] = useState<Rect>(initialFrame);

  const lastOtaCheckRef = useRef(0);

  // Initialize Manus runtime for cookie injection from parent container
  useEffect(() => {
    initManusRuntime();
  }, []);

  // Automatically check and stage OTA updates on launch and when returning to foreground
  useEffect(() => {
    if (Platform.OS === "web" || !Updates.isEnabled) return;
    const runAutoOta = () => {
      const nowMs = Date.now();
      if (nowMs - lastOtaCheckRef.current < 5 * 60 * 1000) return;
      lastOtaCheckRef.current = nowMs;
      void stageAvailableUpdateSilently(Updates);
    };
    const timer = setTimeout(runAutoOta, 3000);
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") runAutoOta();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);

  const handleSafeAreaUpdate = useCallback((metrics: Metrics) => {
    setInsets(metrics.insets);
    setFrame(metrics.frame);
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const unsubscribe = subscribeSafeAreaInsets(handleSafeAreaUpdate);
    return () => unsubscribe();
  }, [handleSafeAreaUpdate]);

  // Create clients once and reuse them
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Disable automatic refetching on window focus for mobile
            refetchOnWindowFocus: false,
            // Retry failed requests once
            retry: 1,
          },
        },
      }),
  );
  const [trpcClient] = useState(() => createTRPCClient());

  // Ensure minimum 8px padding for top and bottom on mobile
  const providerInitialMetrics = useMemo(() => {
    const metrics = initialWindowMetrics ?? { insets: initialInsets, frame: initialFrame };
    return {
      ...metrics,
      insets: {
        ...metrics.insets,
        top: Math.max(metrics.insets.top, 16),
        bottom: Math.max(metrics.insets.bottom, 12),
      },
    };
  }, [initialInsets, initialFrame]);

  const shareIntentOptions = useMemo(
    () => ({
      scheme: isAdminEdition() ? "awwadadmin" : "manus267488805331524",
    }),
    [],
  );

  const content = (
    <ShareIntentProvider options={shareIntentOptions}>
    <GestureHandlerRootView style={{ flex: 1 }}>
      <trpc.Provider client={trpcClient} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          {/* Default to hiding native headers so raw route segments don't appear (e.g. "(tabs)", "products/[id]"). */}
          {/* If a screen needs the native header, explicitly enable it and set a human title via Stack.Screen options. */}
          {/* in order for ios apps tab switching to work properly, use presentation: "fullScreenModal" for login page, whenever you decide to use presentation: "modal*/}
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="ad-view" />
            <Stack.Screen name="submit-ad" />
            <Stack.Screen name="admin" />
            <Stack.Screen name="oauth/callback" />
          </Stack>
          <StatusBar style="auto" />
        </QueryClientProvider>
      </trpc.Provider>
    </GestureHandlerRootView>
    </ShareIntentProvider>
  );

  const shouldOverrideSafeArea = Platform.OS === "web";

  if (shouldOverrideSafeArea) {
    return (
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={providerInitialMetrics}>
          <SafeAreaFrameContext.Provider value={frame}>
            <SafeAreaInsetsContext.Provider value={insets}>
              {content}
            </SafeAreaInsetsContext.Provider>
          </SafeAreaFrameContext.Provider>
        </SafeAreaProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <SafeAreaProvider initialMetrics={providerInitialMetrics}>{content}</SafeAreaProvider>
    </ThemeProvider>
  );
}
