import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  invalidateCache,
  saveActivePinnedTab,
  type TabState,
} from "../../storage";
import { handleTabActivated, handleTabRemoved, initializeLifecycle } from "./lifecycle";
import { pendingRecreationDiscards, tabStateCache, windowTabsMap } from "./state";

type MockFn = ReturnType<typeof vi.fn>;

type MockChrome = typeof chrome & {
  tabs: typeof chrome.tabs & {
    query: MockFn;
    create: MockFn;
    update: MockFn;
  };
  windows: typeof chrome.windows & {
    remove: MockFn;
  };
  alarms: typeof chrome.alarms & {
    clear: MockFn;
  };
};

let mockChrome: MockChrome;
let localStore: Record<string, unknown>;
let sessionStore: Record<string, unknown>;
let nextTabId = 1000;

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

function setWindowState(windowId: number, states: Record<number, TabState>) {
  windowTabsMap.set(windowId, new Set(Object.keys(states).map((id) => Number(id))));
  for (const [tabId, state] of Object.entries(states)) {
    tabStateCache.set(Number(tabId), state);
  }
}

function createChromeMock(): MockChrome {
  return {
    runtime: {
      lastError: undefined,
    },
    storage: {
      local: {
        get: vi.fn((keys: string | string[] | Record<string, unknown>) => {
          const result: Record<string, unknown> = {};
          const keyArray =
            typeof keys === "string"
              ? [keys]
              : Array.isArray(keys)
                ? keys
                : Object.keys(keys);

          for (const key of keyArray) {
            result[key] =
              localStore[key] !== undefined
                ? localStore[key]
                : typeof keys === "object" && !Array.isArray(keys)
                  ? keys[key]
                  : undefined;
          }

          return Promise.resolve(result);
        }),
        set: vi.fn((items: Record<string, unknown>) => {
          Object.assign(localStore, items);
          return Promise.resolve();
        }),
        remove: vi.fn((keys: string | string[]) => {
          const keyArray = typeof keys === "string" ? [keys] : keys;
          for (const key of keyArray) {
            delete localStore[key];
          }
          return Promise.resolve();
        }),
      },
      session: {
        get: vi.fn((keys: string | string[] | Record<string, unknown>) => {
          const result: Record<string, unknown> = {};
          const keyArray =
            typeof keys === "string"
              ? [keys]
              : Array.isArray(keys)
                ? keys
                : Object.keys(keys);

          for (const key of keyArray) {
            result[key] =
              sessionStore[key] !== undefined
                ? sessionStore[key]
                : typeof keys === "object" && !Array.isArray(keys)
                  ? keys[key]
                  : undefined;
          }

          return Promise.resolve(result);
        }),
        set: vi.fn((items: Record<string, unknown>) => {
          Object.assign(sessionStore, items);
          return Promise.resolve();
        }),
      },
    },
    alarms: {
      clear: vi.fn(() => Promise.resolve(true)),
    },
    tabs: {
      query: vi.fn(),
      create: vi.fn(
        (
          createProperties: chrome.tabs.CreateProperties,
          callback?: (tab: chrome.tabs.Tab) => void,
        ) => {
          const createdTab = makeTab({
            id: nextTabId++,
            index: createProperties.index ?? 0,
            pinned: createProperties.pinned ?? false,
            active: createProperties.active ?? true,
            discarded: false,
            windowId: createProperties.windowId ?? 1,
            url: createProperties.url ?? "chrome://newtab/",
          });

          callback?.(createdTab);
          return Promise.resolve(createdTab);
        },
      ),
      update: vi.fn(
        (
          tabId: number,
          updateProperties: chrome.tabs.UpdateProperties,
          callback?: (tab?: chrome.tabs.Tab) => void,
        ) => {
          const updatedTab = makeTab({
            id: tabId,
            index: 0,
            pinned: false,
            active: updateProperties.active ?? false,
            discarded: false,
            windowId: 1,
          });

          callback?.(updatedTab);
          return Promise.resolve(updatedTab);
        },
      ),
    },
    windows: {
      remove: vi.fn(() => Promise.resolve()),
    },
  } as unknown as MockChrome;
}

describe("Lifecycle tab removal", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    localStore = {};
    sessionStore = {};
    nextTabId = 1000;
    mockChrome = createChromeMock();
    vi.stubGlobal("chrome", mockChrome);

    invalidateCache();
    windowTabsMap.clear();
    tabStateCache.clear();
    pendingRecreationDiscards.clear();

    await initializeLifecycle({ ...DEFAULT_SETTINGS, persistPinnedTabs: true });
  });

  afterEach(async () => {
    await vi.runOnlyPendingTimersAsync();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();

    invalidateCache();
    windowTabsMap.clear();
    tabStateCache.clear();
    pendingRecreationDiscards.clear();
  });

  it("closes the window when the last regular tab leaves only hibernated pinned tabs", async () => {
    setWindowState(1, {
      10: { pinned: false, discarded: false, active: true, windowId: 1 },
      11: { pinned: true, discarded: true, active: false, windowId: 1 },
      12: { pinned: true, discarded: true, active: false, windowId: 1 },
    });

    mockChrome.tabs.query.mockResolvedValue([
      makeTab({ id: 11, pinned: true, discarded: false, active: true, windowId: 1 }),
      makeTab({ id: 12, pinned: true, discarded: true, active: false, windowId: 1 }),
    ]);

    await handleTabRemoved(10, { windowId: 1, isWindowClosing: false });

    expect(mockChrome.windows.remove).toHaveBeenCalledWith(1);
    expect(mockChrome.tabs.create).not.toHaveBeenCalled();
  });

  it("recreates a closed active pinned tab in the background and opens a replacement tab", async () => {
    setWindowState(1, {
      21: { pinned: true, discarded: false, active: true, windowId: 1 },
      22: { pinned: true, discarded: true, active: false, windowId: 1 },
    });
    await saveActivePinnedTab(21, "https://mail.example", 0);

    mockChrome.tabs.query.mockResolvedValue([
      makeTab({ id: 22, pinned: true, discarded: false, active: true, windowId: 1 }),
    ]);

    await handleTabRemoved(21, { windowId: 1, isWindowClosing: false });

    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(
      1,
      {
        url: "https://mail.example",
        pinned: true,
        active: false,
        windowId: 1,
        index: 0,
      },
      expect.any(Function),
    );
    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(2, { windowId: 1, active: true });
    expect(mockChrome.tabs.update).not.toHaveBeenCalled();
    expect(mockChrome.windows.remove).not.toHaveBeenCalled();
  });

  it("still opens a replacement tab if activation fires before the pinned tab removal", async () => {
    setWindowState(1, {
      25: { pinned: true, discarded: false, active: true, windowId: 1 },
      26: { pinned: true, discarded: true, active: false, windowId: 1 },
    });
    await saveActivePinnedTab(25, "https://calendar.example", 0);

    mockChrome.tabs.query.mockResolvedValue([
      makeTab({ id: 26, pinned: true, discarded: false, active: true, windowId: 1 }),
    ]);

    handleTabActivated({ tabId: 26, windowId: 1 } as chrome.tabs.TabActiveInfo);
    await vi.runOnlyPendingTimersAsync();
    await handleTabRemoved(25, { windowId: 1, isWindowClosing: false });

    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(
      1,
      {
        url: "https://calendar.example",
        pinned: true,
        active: false,
        windowId: 1,
        index: 0,
      },
      expect.any(Function),
    );
    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(2, { windowId: 1, active: true });
  });

  it("closes the window when the replacement tab is closed before the pinned tab finishes discarding", async () => {
    setWindowState(1, {
      30: { pinned: false, discarded: false, active: true, windowId: 1 },
      31: { pinned: true, discarded: false, active: false, windowId: 1 },
    });
    pendingRecreationDiscards.set(31, "https://mail.example");

    mockChrome.tabs.query.mockResolvedValue([
      makeTab({ id: 31, pinned: true, discarded: false, active: false, windowId: 1 }),
    ]);

    await handleTabRemoved(30, { windowId: 1, isWindowClosing: false });

    expect(mockChrome.windows.remove).toHaveBeenCalledWith(1);
  });

  it("updates cached active tab state on activation", async () => {
    setWindowState(1, {
      40: { pinned: false, discarded: false, active: true, windowId: 1 },
      41: { pinned: true, discarded: true, active: false, windowId: 1 },
    });

    handleTabActivated({ tabId: 41, windowId: 1 } as chrome.tabs.TabActiveInfo);
    await vi.runOnlyPendingTimersAsync();

    expect(tabStateCache.get(40)?.active).toBe(false);
    expect(tabStateCache.get(41)?.active).toBe(true);
  });
});