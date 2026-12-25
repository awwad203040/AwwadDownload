import Constants from "expo-constants";

export function isAdminEdition(): boolean {
  if (process.env.EXPO_PUBLIC_ADMIN_EDITION === "1") return true;
  const extra = Constants.expoConfig?.extra as { adminEdition?: boolean } | undefined;
  return extra?.adminEdition === true;
}
