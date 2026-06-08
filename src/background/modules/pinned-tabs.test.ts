import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  getActivePinnedTabs,
  invalidateCache,
  saveActivePinnedTab,
} from "../../storage";
import { handlePinnedTabReplace } from "./pinned-tabs";
import { setBrowserStartup } from "./state";

let mockStorageStore: Record<string, unknown> = {};
const mockTabs = new Map<number, chrome.tabs.Tab>();

function makeTab(overrides: Partial<chrome.tabs.Tab> = {}): chrome.tabs.Tab {
  return {
    id: 0,
    index: 0,
    windowId: 1,
    active: false,
    pinned: false,
    discarded: false,
    highlighted: false,
    incognito: false,
    selected: false,
    autoDiscardable: true,
    groupId: -1,
    ...overrides,
  } as chrome.tabs.Tab;
}

const mockStorageLocal = {
  get: vi.fn((keys: string | string[] | Record<string, unknown>) => {
    const result: Record<string, unknown> = {};
    const keyArray =
      typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);

    for (const key of keyArray) {
      result[key] =
        mockStorageStore[key] !== undefined
          ? mockStorageStore[key]
          : typeof keys === "object" && !Array.isArray(keys)
            ? keys[key]
            : undefined;
    }

    return Promise.resolve(result);
  }),
  set: vi.fn((items: Record<string, unknown>) => {
    Object.assign(mockStorageStore, items);
    return Promise.resolve();
  }),
  remove: vi.fn((keys: string | string[]) => {
    const keyArray = typeof keys === "string" ? [keys] : keys;
    for (const key of keyArray) {
      delete mockStorageStore[key];
    }
    return Promise.resolve();
  }),
};

const mockTabsApi = {
  get: vi.fn((tabId: number) => {
    const tab = mockTabs.get(tabId);
    if (!tab) {
      return Promise.reject(new Error(`Missing tab ${tabId}`));
    }
    return Promise.resolve(tab);
  }),
};

vi.stubGlobal("chrome", {
  storage: {
    local: mockStorageLocal,
  },
  tabs: mockTabsApi,
});

describe("Pinned tab replacement", () => {
  beforeEach(() => {
    mockStorageStore = {};
    mockTabs.clear();
    invalidateCache();
    setBrowserStartup(false);
    vi.clearAllMocks();
  });

  it("skips migrating baselines during browser startup", async () => {
    await saveActivePinnedTab(10, "https://mail.example/inbox", 0);
    setBrowserStartup(true);
    mockTabs.set(
      20,
      makeTab({ id: 20, pinned: true, url: "https://mail.example/inbox", index: 2 }),
    );

    await handlePinnedTabReplace(20, 10, { ...DEFAULT_SETTINGS, persistPinnedTabs: true });

    expect(mockTabsApi.get).not.toHaveBeenCalled();
    expect(await getActivePinnedTabs()).toEqual({
      "10": { url: "https://mail.example/inbox", index: 0 },
    });
  });

  it("does not migrate baselines to a different replacement tab", async () => {
    await saveActivePinnedTab(10, "https://mail.example/inbox", 0);
    mockTabs.set(20, makeTab({ id: 20, pinned: true, url: "https://calendar.example", index: 3 }));

    await handlePinnedTabReplace(20, 10, { ...DEFAULT_SETTINGS, persistPinnedTabs: true });

    expect(await getActivePinnedTabs()).toEqual({
      "10": { url: "https://mail.example/inbox", index: 0 },
    });
  });

  it("migrates baselines when the replacement tab is the same pinned web tab", async () => {
    await saveActivePinnedTab(10, "https://mail.example/inbox/", 0);
    mockTabs.set(
      20,
      makeTab({ id: 20, pinned: true, url: "https://mail.example/inbox", index: 4 }),
    );

    await handlePinnedTabReplace(20, 10, { ...DEFAULT_SETTINGS, persistPinnedTabs: true });

    expect(await getActivePinnedTabs()).toEqual({
      "20": { url: "https://mail.example/inbox/", index: 4 },
    });
  });
});
