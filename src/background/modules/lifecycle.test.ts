import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  invalidateCache,
  saveActivePinnedTab,
  getActivePinnedTabs,
  type TabState,
} from "../../storage";
import {
  handleTabActivated,
  handleTabRemoved,
  handleTabCreated,
  initializeLifecycle,
} from "./lifecycle";
import { pendingRecreationDiscards, tabStateCache, windowTabsMap } from "./state";

type MockFn = ReturnType<typeof vi.fn>;

type MockChrome = typeof chrome & {
  tabs: typeof chrome.tabs & {
    query: MockFn;
    create: MockFn;
    discard: MockFn;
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
let browserTabsByWindow: Map<number, chrome.tabs.Tab[]>;
let deferCreateCallbacks = false;
let ignoreActiveOnCreate = false;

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

function cloneTab(tab: chrome.tabs.Tab): chrome.tabs.Tab {
  return makeTab({ ...tab });
}

function getWindowTabs(windowId: number): chrome.tabs.Tab[] {
  const tabs = browserTabsByWindow.get(windowId);
  if (!tabs) {
    const nextTabs: chrome.tabs.Tab[] = [];
    browserTabsByWindow.set(windowId, nextTabs);
    return nextTabs;
  }

  return tabs;
}

function reindexWindowTabs(windowId: number) {
  const tabs = getWindowTabs(windowId);
  tabs.forEach((tab, index) => {
    tab.index = index;
  });
}

function setActiveBrowserTab(windowId: number, activeTabId: number | undefined) {
  for (const tab of getWindowTabs(windowId)) {
    tab.active = tab.id === activeTabId;
  }
}

function getActiveBrowserTab(windowId: number) {
  return getWindowTabs(windowId).find((tab) => tab.active);
}

function replaceBrowserTab(
  windowId: number,
  oldTabId: number,
  replacement: Partial<chrome.tabs.Tab>,
) {
  const tabs = getWindowTabs(windowId);
  const existingIndex = tabs.findIndex((tab) => tab.id === oldTabId);
  if (existingIndex === -1) return;

  const existingTab = tabs[existingIndex];
  const replacementTab = makeTab({
    ...existingTab,
    ...replacement,
    index: existingTab.index,
    windowId,
  });
  tabs.splice(existingIndex, 1, replacementTab);
  reindexWindowTabs(windowId);
}

function queryBrowserTabs(queryInfo: chrome.tabs.QueryInfo = {}) {
  let tabs = Array.from(browserTabsByWindow.values()).flat();

  if (queryInfo.windowId !== undefined) {
    tabs = tabs.filter((tab) => tab.windowId === queryInfo.windowId);
  }

  if (queryInfo.active !== undefined) {
    tabs = tabs.filter((tab) => tab.active === queryInfo.active);
  }

  if (queryInfo.pinned !== undefined) {
    tabs = tabs.filter((tab) => tab.pinned === queryInfo.pinned);
  }

  if (queryInfo.discarded !== undefined) {
    tabs = tabs.filter((tab) => tab.discarded === queryInfo.discarded);
  }

  return tabs.map(cloneTab);
}

function setWindowState(windowId: number, states: Record<number, TabState>) {
  windowTabsMap.set(windowId, new Set(Object.keys(states).map((id) => Number(id))));
  const browserTabs: chrome.tabs.Tab[] = [];
  let index = 0;

  for (const [tabId, state] of Object.entries(states)) {
    tabStateCache.set(Number(tabId), state);
    browserTabs.push(
      makeTab({
        id: Number(tabId),
        index,
        windowId,
        pinned: state.pinned,
        discarded: state.discarded,
        active: state.active,
      }),
    );
    index += 1;
  }

  browserTabsByWindow.set(windowId, browserTabs);
}

function createChromeMock(): MockChrome {
  return {
    runtime: {
      lastError: undefined,
      getURL: vi.fn((path: string) => path),
    },
    storage: {
      local: {
        get: vi.fn((keys: string | string[] | Record<string, unknown>) => {
          const result: Record<string, unknown> = {};
          const keyArray =
            typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);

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
            typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);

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
      query: vi.fn((queryInfo?: chrome.tabs.QueryInfo) =>
        Promise.resolve(queryBrowserTabs(queryInfo)),
      ),
      create: vi.fn(
        (
          createProperties: chrome.tabs.CreateProperties,
          callback?: (tab: chrome.tabs.Tab) => void,
        ) => {
          const windowId = createProperties.windowId ?? 1;
          const windowTabs = getWindowTabs(windowId);
          const createdTabId = nextTabId++;
          const requestedIndex = createProperties.index ?? windowTabs.length;
          const nextIndex = Math.max(0, Math.min(requestedIndex, windowTabs.length));
          const shouldActivate = (createProperties.active ?? true) && !ignoreActiveOnCreate;

          const createdTab = makeTab({
            id: createdTabId,
            index: nextIndex,
            pinned: createProperties.pinned ?? false,
            active: shouldActivate,
            discarded: false,
            windowId,
            url: createProperties.url ?? "chrome://newtab/",
          });

          if (shouldActivate) {
            setActiveBrowserTab(windowId, undefined);
          }

          windowTabs.splice(nextIndex, 0, createdTab);
          reindexWindowTabs(windowId);

          const callbackTab = cloneTab(createdTab);
          if (callback) {
            if (deferCreateCallbacks) {
              setTimeout(() => callback(callbackTab), 0);
            } else {
              callback(callbackTab);
            }
          }

          return Promise.resolve(cloneTab(createdTab));
        },
      ),
      discard: vi.fn((tabId?: number) => {
        if (tabId === undefined) return Promise.resolve(undefined);

        const tabs = Array.from(browserTabsByWindow.values()).flat();
        const existingTab = tabs.find((tab) => tab.id === tabId);
        if (!existingTab || existingTab.active || existingTab.discarded) {
          return Promise.resolve(undefined);
        }

        existingTab.discarded = true;
        return Promise.resolve(cloneTab(existingTab));
      }),
      update: vi.fn(
        (
          tabId: number,
          updateProperties: chrome.tabs.UpdateProperties,
          callback?: (tab?: chrome.tabs.Tab) => void,
        ) => {
          const tabs = Array.from(browserTabsByWindow.values()).flat();
          const existingTab = tabs.find((tab) => tab.id === tabId);
          if (!existingTab) {
            callback?.();
            return Promise.resolve(undefined);
          }

          if (updateProperties.active) {
            setActiveBrowserTab(existingTab.windowId, tabId);
          }

          if (updateProperties.pinned !== undefined) {
            existingTab.pinned = updateProperties.pinned;
          }

          if (updateProperties.url !== undefined) {
            existingTab.url = updateProperties.url;
          }

          const updatedTab = cloneTab(existingTab);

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
    browserTabsByWindow = new Map();
    deferCreateCallbacks = false;
    ignoreActiveOnCreate = false;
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

  it("does NOT open a replacement tab and stays on the remaining pinned tab if it is awake", async () => {
    setWindowState(1, {
      21: { pinned: true, discarded: false, active: true, windowId: 1 },
      22: { pinned: true, discarded: false, active: false, windowId: 1 },
    });
    await saveActivePinnedTab(21, "https://mail.example", 0);

    setActiveBrowserTab(1, 22);

    await handleTabRemoved(21, { windowId: 1, isWindowClosing: false });

    // Pinned tab is recreated, but no replacement tab is created.
    expect(mockChrome.tabs.create).toHaveBeenCalledTimes(1);
    expect(mockChrome.tabs.create).toHaveBeenCalledWith(
      {
        url: "https://mail.example",
        pinned: true,
        active: false,
        windowId: 1,
        index: 0,
      },
      expect.any(Function),
    );
    expect(mockChrome.tabs.update).not.toHaveBeenCalled();
    expect(mockChrome.windows.remove).not.toHaveBeenCalled();
    expect(getActiveBrowserTab(1)?.id).toBe(22);
    expect(getActiveBrowserTab(1)?.pinned).toBe(true);
  });

  it("recreates a closed active pinned tab in the background and opens a replacement tab", async () => {
    setWindowState(1, {
      21: { pinned: true, discarded: false, active: true, windowId: 1 },
      22: { pinned: true, discarded: true, active: false, windowId: 1 },
    });
    await saveActivePinnedTab(21, "https://mail.example", 0);

    setActiveBrowserTab(1, 22);

    await handleTabRemoved(21, { windowId: 1, isWindowClosing: false });

    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(1, { windowId: 1, active: true });
    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(
      2,
      {
        url: "https://mail.example",
        pinned: true,
        active: false,
        windowId: 1,
        index: 0,
      },
      expect.any(Function),
    );
    expect(mockChrome.tabs.update).not.toHaveBeenCalled();
    expect(mockChrome.windows.remove).not.toHaveBeenCalled();
    expect(getActiveBrowserTab(1)?.pinned).toBe(false);
  });

  it("still opens a replacement tab if activation fires before the pinned tab removal", async () => {
    setWindowState(1, {
      25: { pinned: true, discarded: false, active: true, windowId: 1 },
      26: { pinned: true, discarded: true, active: false, windowId: 1 },
    });
    await saveActivePinnedTab(25, "https://calendar.example", 0);

    setActiveBrowserTab(1, 26);

    handleTabActivated({ tabId: 26, windowId: 1 } as chrome.tabs.TabActiveInfo);
    await vi.runOnlyPendingTimersAsync();
    await handleTabRemoved(25, { windowId: 1, isWindowClosing: false });

    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(1, { windowId: 1, active: true });
    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(
      2,
      {
        url: "https://calendar.example",
        pinned: true,
        active: false,
        windowId: 1,
        index: 0,
      },
      expect.any(Function),
    );
    expect(getActiveBrowserTab(1)?.pinned).toBe(false);
  });

  it("opens a replacement tab even when the closed pinned tab is not tracked for recreation", async () => {
    setWindowState(1, {
      27: { pinned: true, discarded: false, active: true, windowId: 1 },
      28: { pinned: true, discarded: true, active: false, windowId: 1 },
    });

    setActiveBrowserTab(1, 28);

    handleTabActivated({ tabId: 28, windowId: 1 } as chrome.tabs.TabActiveInfo);
    await vi.runOnlyPendingTimersAsync();
    await handleTabRemoved(27, { windowId: 1, isWindowClosing: false });

    expect(mockChrome.tabs.create).toHaveBeenCalledTimes(1);
    expect(mockChrome.tabs.create).toHaveBeenCalledWith({ windowId: 1, active: true });
    expect(mockChrome.tabs.update).not.toHaveBeenCalled();
    expect(mockChrome.windows.remove).not.toHaveBeenCalled();
    expect(getActiveBrowserTab(1)?.pinned).toBe(false);
  });

  it("does NOT open a replacement tab when a persisted pinned tab is closed after worker state is lost if the remaining pinned tab is awake", async () => {
    await saveActivePinnedTab(29, "https://docs.example", 0);

    browserTabsByWindow.set(1, [
      makeTab({ id: 30, pinned: true, discarded: false, active: true, windowId: 1 }),
    ]);

    await handleTabRemoved(29, { windowId: 1, isWindowClosing: false });

    // Only 1 create call to recreate the pinned tab, no replacement tab created.
    expect(mockChrome.tabs.create).toHaveBeenCalledTimes(1);
    expect(mockChrome.tabs.create).toHaveBeenCalledWith(
      {
        url: "https://docs.example",
        pinned: true,
        active: false,
        windowId: 1,
        index: 0,
      },
      expect.any(Function),
    );
    expect(mockChrome.tabs.update).not.toHaveBeenCalled();
    expect(getActiveBrowserTab(1)?.id).toBe(30);
    expect(getActiveBrowserTab(1)?.pinned).toBe(true);
  });

  it("opens a replacement tab when a persisted pinned tab is closed after worker state is lost if the remaining pinned tab is dormant", async () => {
    await saveActivePinnedTab(29, "https://docs.example", 0);

    browserTabsByWindow.set(1, [
      makeTab({ id: 30, pinned: true, discarded: true, active: true, windowId: 1 }),
    ]);

    await handleTabRemoved(29, { windowId: 1, isWindowClosing: false });

    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(1, { windowId: 1, active: true });
    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(
      2,
      {
        url: "https://docs.example",
        pinned: true,
        active: false,
        windowId: 1,
        index: 0,
      },
      expect.any(Function),
    );
    expect(mockChrome.tabs.update).not.toHaveBeenCalled();
    expect(getActiveBrowserTab(1)?.pinned).toBe(false);
  });

  it("still opens a regular replacement tab when the tab query transiently reports a non-pinned remaining tab", async () => {
    setWindowState(1, {
      32: { pinned: true, discarded: false, active: true, windowId: 1 },
      33: { pinned: true, discarded: true, active: false, windowId: 1 },
    });
    await saveActivePinnedTab(32, "https://chat.example", 0);

    mockChrome.tabs.query.mockImplementationOnce(() =>
      Promise.resolve([
        makeTab({ id: 33, pinned: true, discarded: false, active: true, windowId: 1 }),
        makeTab({ id: 999, pinned: false, discarded: false, active: false, windowId: 1 }),
      ]),
    );

    await handleTabRemoved(32, { windowId: 1, isWindowClosing: false });

    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(1, { windowId: 1, active: true });
    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(
      2,
      {
        url: "https://chat.example",
        pinned: true,
        active: false,
        windowId: 1,
        index: 0,
      },
      expect.any(Function),
    );
  });

  it("re-activates the created regular tab if browser focus stays on a pinned neighbor", async () => {
    setWindowState(1, {
      34: { pinned: true, discarded: false, active: true, windowId: 1 },
      35: { pinned: true, discarded: true, active: false, windowId: 1 },
    });
    await saveActivePinnedTab(34, "https://tasks.example", 0);

    setActiveBrowserTab(1, 35);
    ignoreActiveOnCreate = true;
    deferCreateCallbacks = true;

    // recreatePinnedTab now properly awaits its callback; flush the deferred
    // setTimeout before awaiting handleTabRemoved so the Promise can resolve.
    const removePromise = handleTabRemoved(34, { windowId: 1, isWindowClosing: false });
    await vi.runOnlyPendingTimersAsync();
    await removePromise;

    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(1, { windowId: 1, active: true });
    expect(mockChrome.tabs.update).toHaveBeenCalledWith(expect.any(Number), { active: true });
  });

  it("re-hibernates a waking pinned neighbor even if Chrome replaces its tab id", async () => {
    setWindowState(1, {
      38: { pinned: true, discarded: false, active: true, windowId: 1 },
      39: { pinned: true, discarded: true, active: false, windowId: 1 },
    });
    await saveActivePinnedTab(38, "https://mail.example", 0);
    await saveActivePinnedTab(39, "https://chat.example", 1);

    const defaultCreate = mockChrome.tabs.create.getMockImplementation();
    mockChrome.tabs.create.mockImplementationOnce((createProperties, callback) => {
      replaceBrowserTab(1, 39, {
        id: 40,
        pinned: true,
        active: false,
        discarded: false,
        url: "https://chat.example",
      });

      return defaultCreate?.(createProperties, callback);
    });

    await handleTabRemoved(38, { windowId: 1, isWindowClosing: false });

    expect(mockChrome.tabs.discard).toHaveBeenCalledWith(40);
    expect(getWindowTabs(1).find((tab) => tab.id === 40)?.discarded).toBe(true);
  });

  it("creates the replacement tab before alarm clearing resolves when only dormant pinned tabs remain", async () => {
    setWindowState(1, {
      36: { pinned: true, discarded: false, active: true, windowId: 1 },
      37: { pinned: true, discarded: true, active: false, windowId: 1 },
    });
    await saveActivePinnedTab(36, "https://mail.example", 0);

    let resolveAlarmClear: ((value: boolean) => void) | undefined;
    mockChrome.alarms.clear.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveAlarmClear = resolve;
        }),
    );

    const removalPromise = handleTabRemoved(36, { windowId: 1, isWindowClosing: false });
    await Promise.resolve();
    await Promise.resolve();

    expect(mockChrome.tabs.create).toHaveBeenNthCalledWith(1, { windowId: 1, active: true });

    resolveAlarmClear?.(true);
    await removalPromise;
  });

  it("redirects active focus from an automatically activated dormant pinned tab to an awake pinned tab on tab close", async () => {
    setWindowState(1, {
      41: { pinned: true, discarded: false, active: false, windowId: 1 },
      42: { pinned: true, discarded: true, active: false, windowId: 1 },
      43: { pinned: false, discarded: false, active: true, windowId: 1 },
    });

    // Simulate Chrome making the dormant pinned tab (42) active when regular tab (43) is removed
    mockChrome.tabs.query.mockResolvedValue([
      makeTab({ id: 41, pinned: true, discarded: false, active: false, windowId: 1 }),
      makeTab({ id: 42, pinned: true, discarded: true, active: true, windowId: 1 }),
    ]);

    await handleTabRemoved(43, { windowId: 1, isWindowClosing: false });

    // Focus should be updated to awake pinned tab (41)
    expect(mockChrome.tabs.update).toHaveBeenCalledWith(41, { active: true });
    // Dormant pinned tab (42) should be discarded
    expect(mockChrome.tabs.discard).toHaveBeenCalledWith(42);
  });

  it("redirects active focus to an awake pinned tab when the active pinned tab is closed and Chrome activates a non-pinned tab", async () => {
    setWindowState(1, {
      44: { pinned: true, discarded: false, active: false, windowId: 1 },
      45: { pinned: true, discarded: false, active: true, windowId: 1 },
      46: { pinned: false, discarded: false, active: false, windowId: 1 },
    });
    await saveActivePinnedTab(45, "https://docs.example", 1);

    // Simulate Chrome making the regular tab (46) active when active pinned tab (45) is removed
    mockChrome.tabs.query.mockResolvedValue([
      makeTab({ id: 44, pinned: true, discarded: false, active: false, windowId: 1 }),
      makeTab({ id: 46, pinned: false, discarded: false, active: true, windowId: 1 }),
    ]);

    await handleTabRemoved(45, { windowId: 1, isWindowClosing: false });

    // Pinned tab (45) is recreated, and focus is redirected to awake pinned tab (44) instead of regular tab (46)
    expect(mockChrome.tabs.update).toHaveBeenCalledWith(44, { active: true });
  });

  it("closes the window when the replacement tab is closed before the pinned tab finishes discarding", async () => {
    setWindowState(1, {
      30: { pinned: false, discarded: false, active: true, windowId: 1 },
      31: { pinned: true, discarded: false, active: false, windowId: 1 },
    });
    pendingRecreationDiscards.set(31, "https://mail.example");

    setActiveBrowserTab(1, undefined);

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

  describe("handleTabCreated", () => {
    it("saves a pinned web tab to active pinned registry when created", async () => {
      const tab = makeTab({
        id: 50,
        windowId: 1,
        pinned: true,
        url: "https://example.com",
        index: 0,
      });

      await handleTabCreated(tab);

      const activePinned = await getActivePinnedTabs();
      expect(activePinned["50"]).toEqual({ url: "https://example.com", index: 0 });
    });

    it("does not save a non-pinned web tab or native/blank pinned tab when created", async () => {
      const regularTab = makeTab({
        id: 51,
        windowId: 1,
        pinned: false,
        url: "https://example.com",
        index: 1,
      });
      const nativePinnedTab = makeTab({
        id: 52,
        windowId: 1,
        pinned: true,
        url: "chrome://newtab/",
        index: 2,
      });

      await handleTabCreated(regularTab);
      await handleTabCreated(nativePinnedTab);

      const activePinned = await getActivePinnedTabs();
      expect(activePinned["51"]).toBeUndefined();
      expect(activePinned["52"]).toBeUndefined();
    });
  });
});
