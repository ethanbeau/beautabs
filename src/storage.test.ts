import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  getSettings,
  saveSettings,
  getActivePinnedTabs,
  saveActivePinnedTab,
  removeActivePinnedTab,
  clearActivePinnedTabs,
  DEFAULT_SETTINGS,
} from "./storage";

// Mock chrome storage
let mockStorageStore: Record<string, any> = {};

const mockStorageLocal = {
  get: vi.fn(
    (
      keys: string | string[] | Record<string, any>,
      callback: (result: Record<string, any>) => void,
    ) => {
      const result: Record<string, any> = {};
      if (typeof keys === "string") {
        result[keys] = mockStorageStore[keys];
      } else if (Array.isArray(keys)) {
        keys.forEach((k) => {
          result[k] = mockStorageStore[k];
        });
      } else if (typeof keys === "object") {
        Object.keys(keys).forEach((k) => {
          result[k] = mockStorageStore[k] !== undefined ? mockStorageStore[k] : keys[k];
        });
      }
      callback(result);
    },
  ),
  set: vi.fn((items: Record<string, any>, callback?: () => void) => {
    Object.assign(mockStorageStore, items);
    if (callback) callback();
  }),
  remove: vi.fn((keys: string | string[], callback?: () => void) => {
    if (typeof keys === "string") {
      delete mockStorageStore[keys];
    } else {
      keys.forEach((k) => delete mockStorageStore[k]);
    }
    if (callback) callback();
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
    vi.clearAllMocks();
  });

  it("should return default settings when storage is empty", async () => {
    const settings = await getSettings();
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it("should save and retrieve custom settings", async () => {
    await saveSettings({
      hibernationTimeout: 45,
      pinnedBaselines: ["https://github.com"],
      exceptionsList: ["slack.com", "spotify.com"],
      exemptAudible: false,
      exemptPinned: false,
      exemptActiveOnlyFocused: true,
    });

    const settings = await getSettings();
    expect(settings.hibernationTimeout).toBe(45);
    expect(settings.pinnedBaselines).toEqual(["https://github.com"]);
    expect(settings.exceptionsList).toEqual(["slack.com", "spotify.com"]);
    expect(settings.exemptAudible).toBe(false);
    expect(settings.exemptPinned).toBe(false);
    expect(settings.exemptActiveOnlyFocused).toBe(true);
  });

  it("should patch partial settings correctly", async () => {
    await saveSettings({ hibernationTimeout: 60 });
    let settings = await getSettings();
    expect(settings.hibernationTimeout).toBe(60);
    expect(settings.pinnedBaselines).toEqual([]);
    expect(settings.exceptionsList).toEqual([]);
    expect(settings.exemptAudible).toBe(true);
    expect(settings.exemptPinned).toBe(false);
    expect(settings.exemptActiveOnlyFocused).toBe(false);

    await saveSettings({ exceptionsList: ["netflix.com"], exemptAudible: false });
    settings = await getSettings();
    expect(settings.hibernationTimeout).toBe(60);
    expect(settings.exceptionsList).toEqual(["netflix.com"]);
    expect(settings.exemptAudible).toBe(false);
    expect(settings.exemptPinned).toBe(false);
  });

  it("should handle active pinned tabs mapping", async () => {
    let active = await getActivePinnedTabs();
    expect(active).toEqual({});

    await saveActivePinnedTab(123, "https://gmail.com");
    active = await getActivePinnedTabs();
    expect(active).toEqual({ "123": "https://gmail.com" });

    await saveActivePinnedTab(456, "https://slack.com");
    active = await getActivePinnedTabs();
    expect(active).toEqual({
      "123": "https://gmail.com",
      "456": "https://slack.com",
    });

    await removeActivePinnedTab(123);
    active = await getActivePinnedTabs();
    expect(active).toEqual({ "456": "https://slack.com" });

    await clearActivePinnedTabs();
    active = await getActivePinnedTabs();
    expect(active).toEqual({});
  });
});
