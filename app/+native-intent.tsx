export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (/^https?:\/\//i.test(path)) {
      return `/?incomingUrl=${encodeURIComponent(path)}`;
    }
  } catch {
    // Fall back to default Expo Router resolution
  }
  return path;
}
