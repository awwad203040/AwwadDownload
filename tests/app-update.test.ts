import { describe, expect, it, vi } from "vitest";
import {
  applyAvailableUpdate,
  currentBundleLabel,
  stageAvailableUpdateSilently,
  type AppUpdatesModule,
} from "../lib/app-update";

function fakeUpdates(overrides: Partial<AppUpdatesModule> = {}): AppUpdatesModule {
  return {
    isEnabled: true,
    updateId: null,
    isEmbeddedLaunch: true,
    checkForUpdateAsync: vi.fn(async () => ({ isAvailable: false })),
    fetchUpdateAsync: vi.fn(async () => ({ isNew: false })),
    reloadAsync: vi.fn(async () => undefined),
    ...overrides,
  };
}

describe("applyAvailableUpdate", () => {
  it("does nothing when updates are disabled", async () => {
    const updates = fakeUpdates({ isEnabled: false });
    await expect(applyAvailableUpdate(updates)).resolves.toBe("disabled");
    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  it("stays put when no update is available", async () => {
    const updates = fakeUpdates();
    await expect(applyAvailableUpdate(updates)).resolves.toBe("up-to-date");
    expect(updates.fetchUpdateAsync).not.toHaveBeenCalled();
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  it("downloads and reloads into a new update in the same session", async () => {
    const onApplying = vi.fn();
    const updates = fakeUpdates({
      checkForUpdateAsync: vi.fn(async () => ({ isAvailable: true })),
      fetchUpdateAsync: vi.fn(async () => ({ isNew: true })),
    });
    await expect(applyAvailableUpdate(updates, onApplying)).resolves.toBe("reloading");
    expect(onApplying).toHaveBeenCalledOnce();
    expect(updates.reloadAsync).toHaveBeenCalledOnce();
  });

  it("does not reload when the fetched update is not new", async () => {
    const updates = fakeUpdates({
      checkForUpdateAsync: vi.fn(async () => ({ isAvailable: true })),
      fetchUpdateAsync: vi.fn(async () => ({ isNew: false })),
    });
    await expect(applyAvailableUpdate(updates)).resolves.toBe("up-to-date");
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  it("swallows update-check failures so the app keeps running", async () => {
    const updates = fakeUpdates({
      checkForUpdateAsync: vi.fn(async () => { throw new Error("offline"); }),
    });
    await expect(applyAvailableUpdate(updates)).resolves.toBe("failed");
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });
});

describe("stageAvailableUpdateSilently", () => {
  it("downloads new OTA update without forcing reloadAsync on launch", async () => {
    const updates = fakeUpdates({
      checkForUpdateAsync: vi.fn(async () => ({ isAvailable: true })),
      fetchUpdateAsync: vi.fn(async () => ({ isNew: true })),
    });
    await expect(stageAvailableUpdateSilently(updates)).resolves.toBe("ready");
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  it("returns up-to-date when no update is available", async () => {
    const updates = fakeUpdates();
    await expect(stageAvailableUpdateSilently(updates)).resolves.toBe("up-to-date");
    expect(updates.reloadAsync).not.toHaveBeenCalled();
  });

  it("swallows errors cleanly", async () => {
    const updates = fakeUpdates({
      checkForUpdateAsync: vi.fn(async () => { throw new Error("network"); }),
    });
    await expect(stageAvailableUpdateSilently(updates)).resolves.toBe("failed");
  });
});

describe("currentBundleLabel", () => {
  it("labels the embedded bundle", () => {
    expect(currentBundleLabel({ updateId: null, isEmbeddedLaunch: true })).toBe("حزمة التطبيق المضمّنة");
  });

  it("labels an OTA bundle by the first block of its update id", () => {
    expect(currentBundleLabel({
      updateId: "b2cff412-14b5-42bf-a42d-b6a2180d9e3c",
      isEmbeddedLaunch: false,
    })).toBe("حزمة تحديث b2cff412");
  });
});
