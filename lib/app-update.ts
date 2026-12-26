/**
 * In-app OTA update application.
 *
 * With `checkAutomatically: "ON_LOAD"` and `fallbackToCacheTimeout: 0`, the
 * native layer only *downloads* a new JavaScript bundle in the background
 * after launch; it runs on the *following* launch. In practice a user who
 * closes and reopens the app once still sees the old bundle (this is what
 * happened with build 19: the update server already served the new bundle,
 * but the phone kept running the previous one, so the new direct-file
 * download button never appeared).
 *
 * To make updates land in the same session, the app explicitly checks on
 * launch, downloads any available update, and reloads into it right away.
 * Every failure is swallowed: a broken update check must never block the
 * app, and the previously running bundle stays in place.
 */

export type AppUpdatesModule = {
  isEnabled: boolean;
  updateId: string | null;
  isEmbeddedLaunch: boolean;
  checkForUpdateAsync(): Promise<{ isAvailable: boolean }>;
  fetchUpdateAsync(): Promise<{ isNew: boolean }>;
  reloadAsync(): Promise<void>;
};

export type AppUpdateOutcome =
  | "disabled"
  | "up-to-date"
  | "reloading"
  | "failed";

/**
 * Check for an OTA update and, if one is available and new, download it and
 * reload the app into it. `onApplying` fires just before the reload so the
 * UI can tell the user what is happening.
 */
export async function applyAvailableUpdate(
  updates: AppUpdatesModule,
  onApplying?: () => void,
): Promise<AppUpdateOutcome> {
  if (!updates.isEnabled) return "disabled";
  try {
    const check = await updates.checkForUpdateAsync();
    if (!check.isAvailable) return "up-to-date";
    const fetched = await updates.fetchUpdateAsync();
    if (!fetched.isNew) return "up-to-date";
    onApplying?.();
    await updates.reloadAsync();
    return "reloading";
  } catch {
    return "failed";
  }
}

export type StageUpdateOutcome =
  | "disabled"
  | "up-to-date"
  | "ready"
  | "failed";

/**
 * Download an available OTA update silently in the background without calling
 * `reloadAsync()` on launch (so startup never blinks or loops). The downloaded
 * update applies automatically on the next app launch, or immediately if the
 * user taps the "apply now" prompt.
 */
export async function stageAvailableUpdateSilently(
  updates: AppUpdatesModule,
  onDownloading?: () => void,
  onError?: (message: string) => void,
): Promise<StageUpdateOutcome> {
  if (!updates.isEnabled) return "disabled";
  try {
    const check = await updates.checkForUpdateAsync();
    if (!check.isAvailable) return "up-to-date";
    onDownloading?.();
    const fetched = await updates.fetchUpdateAsync();
    return fetched.isNew ? "ready" : "up-to-date";
  } catch (err) {
    onError?.(err instanceof Error ? err.message : "unknown_ota_error");
    return "failed";
  }
}

/**
 * Short human-readable label of the JavaScript bundle currently running, so
 * the user (and support screenshots) can tell whether an OTA update has
 * actually been applied: the embedded bundle shipped inside the APK, or an
 * OTA bundle identified by the first block of its update id.
 */
export function currentBundleLabel(updates: Pick<AppUpdatesModule, "updateId" | "isEmbeddedLaunch">): string {
  if (updates.isEmbeddedLaunch || !updates.updateId) return "حزمة التطبيق المضمّنة";
  return `حزمة تحديث ${updates.updateId.split("-")[0]}`;
}
