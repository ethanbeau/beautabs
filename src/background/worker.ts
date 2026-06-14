import {
  getSettings,
  getActivePinnedTabs,
  replaceActivePinnedTabs,
  DEFAULT_SETTINGS,
  type Settings,
  type PinnedTabEntry,
  getSessionInitialized,
  setSessionInitialized,
} from "../storage";
import {
  isInitialized,
  setInitialized,
  setBrowserStartup,
  windowTabsMap,
  tabStateCache,
  pendingRecreationDiscards,
  restoreState,
  debouncedPersistState,
  lastFocusedWindowId,
  setLastFocusedWindowId,
} from "./modules/state";
import {
  updateTabAlarm,
  updateAllTabAlarms,
  updateTabAlarmsByIds,
  isTabExempt,
} from "./modules/hibernation";
import { normalizeUrl, isWebUrl } from "../utils";
import { handlePinnedTabMove, handlePinnedTabReplace } from "./modules/pinned-tabs";
import {
  initializeLifecycle,
  updateSettings,
  handleTabCreated,
  handleTabActivated,
  handleTabUpdated,
  handleTabRemoved,
  handleAlarm,
} from "./modules/lifecycle";

let cachedSettings: Settings = DEFAULT_SETTINGS;

function logWorkerTrace(event: string, details: Record<string, any>) {
  console.debug(`beautabs:worker:${event}`, details);
}

/**
 * Scan all browser tabs to sync active pinned tabs and schedule alarms for inactive ones.
 */
async function initializeAllTabs() {
  if (isInitialized) return;
  setInitialized(true);
  setBrowserStartup(true);

  try {
    // 1. Load configuration and restore session state
    cachedSettings = await getSettings();
    await initializeLifecycle(cachedSettings);
    await restoreState();

    const sessionInit = await getSessionInitialized();
    if (sessionInit) {
      setBrowserStartup(false);
      return;
    }
    await setSessionInitialized(true);

    // 2. Query all existing tabs, then fetch baseline data in parallel
    const tabs = await chrome.tabs.query({});
    windowTabsMap.clear();
    tabStateCache.clear();

    const [previousActivePinned, lastFocusedWindow] = await Promise.all([
      cachedSettings.persistPinnedTabs
        ? getActivePinnedTabs()
        : Promise.resolve({} as Record<string, PinnedTabEntry>),
      chrome.windows.getLastFocused().catch(() => null),
    ]);
    const previousPinnedUrls = new Map(
      Object.values(previousActivePinned).map((e) => [normalizeUrl(e.url), e]),
    );
    const lastFocusedId = lastFocusedWindow?.id;
    if (lastFocusedId !== undefined) setLastFocusedWindowId(lastFocusedId);

    // 3. Single pass: build state maps, sync pinned tabs, schedule hibernation alarms
    const openPinnedUrls = new Set<string>();
    const newMappings: Record<string, PinnedTabEntry> = {};

    for (const tab of tabs) {
      if (tab.id === undefined) continue;

      if (tab.windowId !== undefined) {
        if (!windowTabsMap.has(tab.windowId)) windowTabsMap.set(tab.windowId, new Set());
        windowTabsMap.get(tab.windowId)!.add(tab.id);
        tabStateCache.set(tab.id, {
          pinned: tab.pinned,
          discarded: tab.discarded,
          active: tab.active,
          windowId: tab.windowId,
        });
      }

      const url = tab.url || tab.pendingUrl;
      if (tab.pinned && url && isWebUrl(url)) {
        openPinnedUrls.add(normalizeUrl(url));
        newMappings[tab.id.toString()] = { url, index: tab.index };

        // Re-discard pinned tabs if hibernation is enabled
        if (!tab.active && !tab.discarded && cachedSettings.hibernatePinnedTabs) {
          if (tab.status === "complete") {
            chrome.tabs.discard(tab.id).catch(() => {});
          } else {
            pendingRecreationDiscards.set(tab.id, url);
          }
        }
      }

      await updateTabAlarm(tab, lastFocusedId);
    }

    // 6. Restore missing pinned tabs from baseline
    const restorePromises: Promise<void>[] = [];
    for (const [normUrl, originalEntry] of previousPinnedUrls.entries()) {
      if (!openPinnedUrls.has(normUrl)) {
        const promise = new Promise<void>((resolve) => {
          chrome.tabs.create(
            {
              url: originalEntry.url,
              pinned: true,
              active: false,
              index: originalEntry.index,
            },
            (newTab) => {
              if (chrome.runtime.lastError) {
                // Handle edge cases where current window isn't available
                chrome.windows.create({ url: originalEntry.url }, (newWindow) => {
                  const firstTab = newWindow?.tabs?.[0];
                  if (firstTab?.id !== undefined) {
                    chrome.tabs.update(firstTab.id, { pinned: true }, (updatedTab) => {
                      if (updatedTab?.id) {
                        newMappings[updatedTab.id.toString()] = {
                          url: originalEntry.url,
                          index: updatedTab.index,
                        };
                      }
                      resolve();
                    });
                  } else resolve();
                });
                return;
              }
              if (newTab?.id) {
                newMappings[newTab.id.toString()] = { url: originalEntry.url, index: newTab.index };
                pendingRecreationDiscards.set(newTab.id, originalEntry.url);
              }
              resolve();
            },
          );
        });
        restorePromises.push(promise);
      }
    }

    await Promise.all(restorePromises);

    // Save synchronized mappings back to storage
    await replaceActivePinnedTabs(newMappings);
    debouncedPersistState();
  } catch (error) {
    console.error("Error during initialization:", error);
  } finally {
    setBrowserStartup(false);
  }
}

let initPromise: Promise<void> | null = null;

function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = initializeAllTabs();
  }
  return initPromise;
}

// Event Listeners

chrome.storage.onChanged.addListener(async (changes, area) => {
  await ensureInitialized();
  if (area === "local" && changes.beautabs_settings) {
    cachedSettings = changes.beautabs_settings.newValue ?? DEFAULT_SETTINGS;
    updateSettings(cachedSettings);
    updateAllTabAlarms(true);
  }
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  await ensureInitialized();
  const previousWindowId = lastFocusedWindowId;
  setLastFocusedWindowId(windowId);
  if (cachedSettings.exemptActiveOnlyFocused) {
    // Only update tabs in the two affected windows rather than a full scan
    const tabIdsToUpdate: number[] = [];
    if (previousWindowId !== undefined) {
      const prevTabs = windowTabsMap.get(previousWindowId);
      if (prevTabs) tabIdsToUpdate.push(...prevTabs);
    }
    if (windowId !== chrome.windows.WINDOW_ID_NONE) {
      const newTabs = windowTabsMap.get(windowId);
      if (newTabs) tabIdsToUpdate.push(...newTabs);
    }
    if (tabIdsToUpdate.length > 0) updateTabAlarmsByIds(tabIdsToUpdate);
    else updateAllTabAlarms();
  }
});

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  await ensureInitialized();
  logWorkerTrace("onActivated", activeInfo);
  handleTabActivated(activeInfo);

  // Always scope to the active window — isTabExempt handles exemptActiveOnlyFocused per-tab
  const windowTabs = windowTabsMap.get(activeInfo.windowId);
  if (windowTabs) {
    updateTabAlarmsByIds(Array.from(windowTabs));
  } else {
    updateTabAlarmsByIds([activeInfo.tabId]);
  }
});

let sidePanelPort: chrome.runtime.Port | null = null;
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "sidepanel") {
    sidePanelPort = port;
    port.onDisconnect.addListener(() => {
      sidePanelPort = null;
    });
  }
});

chrome.action.onClicked.addListener((tab) => {
  if (cachedSettings.enableSidebar === false) return;
  if (sidePanelPort) {
    sidePanelPort.postMessage({ action: "close_sidebar" });
  } else if (tab.windowId !== undefined) {
    chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error);
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "open_bookmarks_sidebar") {
    if (cachedSettings.enableSidebar === false) return;
    if (sidePanelPort) {
      sidePanelPort.postMessage({ action: "close_sidebar" });
    } else {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]?.windowId !== undefined) {
          chrome.sidePanel.open({ windowId: tabs[0].windowId }).catch(console.error);
        }
      });
    }
  }
});

chrome.tabs.onCreated.addListener(async (tab) => {
  await ensureInitialized();
  logWorkerTrace("onCreated", {
    id: tab.id,
    windowId: tab.windowId,
    index: tab.index,
    pinned: tab.pinned,
    active: tab.active,
    discarded: tab.discarded,
    url: tab.url,
    pendingUrl: tab.pendingUrl,
  });
  handleTabCreated(tab);
});
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  await ensureInitialized();
  logWorkerTrace("onUpdated", {
    tabId,
    windowId: tab.windowId,
    changeInfo,
    pinned: tab.pinned,
    active: tab.active,
    discarded: tab.discarded,
    url: tab.url,
    pendingUrl: tab.pendingUrl,
  });
  handleTabUpdated(tabId, changeInfo, tab);
});
chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  await ensureInitialized();
  logWorkerTrace("onRemoved", { tabId, ...removeInfo });
  await handleTabRemoved(tabId, removeInfo);
});
chrome.alarms.onAlarm.addListener(async (alarm) => {
  await ensureInitialized();
  await handleAlarm(alarm);
});

chrome.tabs.onAttached.addListener(async (tabId, attachInfo) => {
  await ensureInitialized();
  if (!windowTabsMap.has(attachInfo.newWindowId))
    windowTabsMap.set(attachInfo.newWindowId, new Set());
  windowTabsMap.get(attachInfo.newWindowId)!.add(tabId);
  const state = tabStateCache.get(tabId);
  if (state) state.windowId = attachInfo.newWindowId;
  debouncedPersistState();
});

chrome.tabs.onDetached.addListener(async (tabId, detachInfo) => {
  await ensureInitialized();
  const tabsInWindow = windowTabsMap.get(detachInfo.oldWindowId);
  if (tabsInWindow) {
    tabsInWindow.delete(tabId);
    if (tabsInWindow.size === 0) windowTabsMap.delete(detachInfo.oldWindowId);
  }
  debouncedPersistState();
});

chrome.tabs.onMoved.addListener(async (tabId, moveInfo) => {
  await ensureInitialized();
  handlePinnedTabMove(tabId, moveInfo.toIndex, cachedSettings);
});

chrome.tabs.onReplaced.addListener(async (addedTabId, removedTabId) => {
  await ensureInitialized();
  logWorkerTrace("onReplaced", { addedTabId, removedTabId });
  for (const tabs of windowTabsMap.values()) {
    if (tabs.has(removedTabId)) {
      tabs.delete(removedTabId);
      tabs.add(addedTabId);
      break;
    }
  }
  const state = tabStateCache.get(removedTabId);
  if (state) {
    tabStateCache.set(addedTabId, { ...state });
    tabStateCache.delete(removedTabId);
  }
  if (pendingRecreationDiscards.has(removedTabId)) {
    const url = pendingRecreationDiscards.get(removedTabId)!;
    pendingRecreationDiscards.delete(removedTabId);
    pendingRecreationDiscards.set(addedTabId, url);
  }
  await handlePinnedTabReplace(addedTabId, removedTabId, cachedSettings);
  debouncedPersistState();
});

chrome.windows.onCreated.addListener(async () => {
  try {
    const windows = await chrome.windows.getAll();
    if (windows.length === 1) await ensureInitialized();
  } catch {}
});

chrome.windows.onRemoved.addListener(async () => {
  try {
    const windows = await chrome.windows.getAll();
    if (windows.length === 0) {
      setInitialized(false);
      initPromise = null;
    }
  } catch {}
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === "hibernate_all_now") {
    ensureInitialized()
      .then(async () => {
        const tabs = await chrome.tabs.query({});
        let count = 0;
        for (const tab of tabs) {
          if (tab.id === undefined || tab.discarded) continue;
          const exempt = await isTabExempt(tab);
          if (!exempt) {
            try {
              await chrome.tabs.discard(tab.id);
              count++;
            } catch {}
          }
        }
        sendResponse({ count });
      })
      .catch(() => sendResponse({ count: 0 }));
    return true; // keep message channel open for async response
  }
});

async function startExtension() {
  try {
    const windows = await chrome.windows.getAll();
    if (windows.length > 0) await ensureInitialized();
  } catch {
    await ensureInitialized();
  }
}

startExtension();
