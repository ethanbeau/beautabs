import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  getSettings,
  saveSettings,
  getActivePinnedTabs,
  saveActivePinnedTab,
  replaceActivePinnedTabs,
  removeActivePinnedTab,
  DEFAULT_SETTINGS,
  getFolderCustomizations,
  saveFolderCustomization,
  removeFolderCustomization,
  invalidateCache,
  type PinnedTabEntry,
} from "./storage";

// Mock chrome storage
let mockStorageStore: Record<string, any> = {};

const mockStorageLocal = {
  get: vi.fn((keys: string | string[] | Record<string, any>) => {
    const result: Record<string, any> = {};
    const keyArray =
      typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);

    keyArray.forEach((k) => {
      result[k] =
        mockStorageStore[k] !== undefined
          ? mockStorageStore[k]
          : typeof keys === "object" && !Array.isArray(keys)
            ? keys[k]
            : undefined;
    });
    return Promise.resolve(result);
  }),
  set: vi.fn((items: Record<string, any>) => {
    Object.assign(mockStorageStore, items);
    return Promise.resolve();
  }),
  remove: vi.fn((keys: string | string[]) => {
    if (typeof keys === "string") {
      delete mockStorageStore[keys];
    } else {
      keys.forEach((k) => delete mockStorageStore[k]);
    }
    return Promise.resolve();
  }),
};

// Expose mock global chrome object
vi.stubGlobal("chrome", {
  storage: {
    local: mockStorageLocal,
  },
});

describe("Storage Module", () => {
  beforeEach(() => {
    mockStorageStore = {};
    invalidateCache();
    vi.clearAllMocks();
  });

  it("should return default settings when storage is empty", async () => {
    const settings = await getSettings();
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it("should save and retrieve custom settings", async () => {
    await saveSettings({
      hibernationTimeout: 45,
      exceptionsList: ["slack.com", "spotify.com"],
      exemptAudible: false,
      exemptActiveOnlyFocused: true,
      hibernateRegularTabs: false,
      hibernatePinnedTabs: false,
      persistPinnedTabs: false,
    });

    const settings = await getSettings();
    expect(settings.hibernationTimeout).toBe(45);
    expect(settings.exceptionsList).toEqual(["slack.com", "spotify.com"]);
    expect(settings.exemptAudible).toBe(false);
    expect(settings.exemptActiveOnlyFocused).toBe(true);
    expect(settings.hibernateRegularTabs).toBe(false);
    expect(settings.hibernatePinnedTabs).toBe(false);
    expect(settings.persistPinnedTabs).toBe(false);
  });

  it("should patch partial settings correctly", async () => {
    await saveSettings({ hibernationTimeout: 60 });
    let settings = await getSettings();
    expect(settings.hibernationTimeout).toBe(60);
    expect(settings.exceptionsList).toEqual([]);
    expect(settings.exemptAudible).toBe(true);
    expect(settings.exemptActiveOnlyFocused).toBe(false);
    expect(settings.hibernateRegularTabs).toBe(true);
    expect(settings.hibernatePinnedTabs).toBe(true);
    expect(settings.persistPinnedTabs).toBe(true);

    await saveSettings({ exceptionsList: ["netflix.com"], exemptAudible: false });
    settings = await getSettings();
    expect(settings.hibernationTimeout).toBe(60);
    expect(settings.exceptionsList).toEqual(["netflix.com"]);
    expect(settings.exemptAudible).toBe(false);
    expect(settings.hibernateRegularTabs).toBe(true);
  });

  it("should handle new tab clock and gradient settings", async () => {
    await saveSettings({
      use24HourClock: true,
      showSeconds: true,
      newTabBottomGradient: true,
    });

    const settings = await getSettings();
    expect(settings.use24HourClock).toBe(true);
    expect(settings.showSeconds).toBe(true);
    expect(settings.newTabBottomGradient).toBe(true);
  });

  it("should migrate deprecated exemptPinned to hibernatePinnedTabs", async () => {
    // Simulate old storage with exemptPinned: true but no hibernatePinnedTabs
    mockStorageStore["beautabs_settings"] = { exemptPinned: true };
    const settings = await getSettings();
    expect(settings.hibernatePinnedTabs).toBe(false);
  });

  it("should handle active pinned tabs mapping", async () => {
    let active = await getActivePinnedTabs();
    expect(active).toEqual({});

    await saveActivePinnedTab(123, "https://gmail.com", 0);
    active = await getActivePinnedTabs();
    expect(active).toEqual({ "123": { url: "https://gmail.com", index: 0 } });

    await saveActivePinnedTab(456, "https://slack.com", 2);
    active = await getActivePinnedTabs();
    expect(active).toEqual({
      "123": { url: "https://gmail.com", index: 0 },
      "456": { url: "https://slack.com", index: 2 },
    });

    await removeActivePinnedTab(123);
    active = await getActivePinnedTabs();
    expect(active).toEqual({ "456": { url: "https://slack.com", index: 2 } });
  });

  it("should migrate old string format to PinnedTabEntry", async () => {
    mockStorageStore["beautabs_active_pinned_tabs"] = { "99": "https://old.com" };
    const active = await getActivePinnedTabs();
    expect(active["99"]).toEqual<PinnedTabEntry>({ url: "https://old.com", index: 0 });
  });

  it("should replace active pinned tabs mapping and refresh the cache", async () => {
    await saveActivePinnedTab(123, "https://gmail.com", 0);

    await replaceActivePinnedTabs({
      "456": { url: "https://calendar.google.com", index: 2 },
    });

    const active = await getActivePinnedTabs();
    expect(active).toEqual({
      "456": { url: "https://calendar.google.com", index: 2 },
    });
  });

  it("should save, retrieve, and remove folder customizations", async () => {
    let customs = await getFolderCustomizations();
    expect(customs).toEqual({});

    await saveFolderCustomization("folder-1", { emoji: "💼", color: "#3b82f6" });
    customs = await getFolderCustomizations();
    expect(customs["folder-1"]).toEqual({ emoji: "💼", color: "#3b82f6" });

    await saveFolderCustomization("folder-2", { emoji: "🏠" });
    customs = await getFolderCustomizations();
    expect(customs["folder-2"]).toEqual({ emoji: "🏠" });
    expect(customs["folder-1"]).toEqual({ emoji: "💼", color: "#3b82f6" });

    await removeFolderCustomization("folder-1");
    customs = await getFolderCustomizations();
    expect(customs["folder-1"]).toBeUndefined();
    expect(customs["folder-2"]).toEqual({ emoji: "🏠" });
  });
});
