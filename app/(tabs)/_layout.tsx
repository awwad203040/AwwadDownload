import { Tabs } from "expo-router";
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HapticTab } from "@/components/haptic-tab";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { useColors } from "@/hooks/use-colors";

export default function TabLayout() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const bottomPadding = Platform.OS === "web" ? 12 : Math.max(insets.bottom, 8);
  return (
    <Tabs screenOptions={{
      tabBarActiveTintColor: colors.tint,
      tabBarInactiveTintColor: "#81918D",
      headerShown: false,
      tabBarButton: HapticTab,
      tabBarLabelStyle: { fontSize: 10, fontWeight: "700", marginTop: -2 },
      tabBarStyle: { paddingTop: 7, paddingBottom: bottomPadding, height: 58 + bottomPadding, backgroundColor: "#FFFFFF", borderTopColor: "#E5EBE7", borderTopWidth: 0.5 },
    }}>
      <Tabs.Screen name="index" options={{ title: "تحميل", tabBarIcon: ({ color }) => <IconSymbol size={23} name="arrow.down.circle.fill" color={color} /> }} />
      <Tabs.Screen name="community" options={{ title: "الإعلانات والتواصل", tabBarIcon: ({ color }) => <IconSymbol size={23} name="megaphone.fill" color={color} /> }} />
      <Tabs.Screen name="history" options={{ title: "السجل", tabBarIcon: ({ color }) => <IconSymbol size={23} name="clock.fill" color={color} /> }} />
    </Tabs>
  );
}
