import {
  getSettings,
  getActivePinnedTabs,
  DEFAULT_SETTINGS,
  type Settings,
  type PinnedTabEntry,
} from "../storage";
import {
  isInitialized,
  setInitialized,
  isBrowserStartup,
  setBrowserStartup,
  windowTabsMap,
  tabStateCache,
  pendingRecreationDiscards,
  restoreState,
  debouncedPersistState,
  setLastFocusedWindowId,
} from "./modules/state";
import {
  updateTabAlarm,
  updateAllTabAlarms,
  setCachedSettings,
} from "./modules/hibernation";
import { normalizeUrl, getAlarmName, getTabIdFromAlarmName } from "./modules/utils";
import { handlePinnedTabMove, handlePinnedTabReplace } from "./modules/pinned-tabs";
import {
  initializeLifecycle,
  updateSettings,
  handleTabCreated,
  handleTabUpdated,
  handleTabRemoved,
  handleAlarm,
} from "./modules/lifecycle";

let cachedSettings: Settings = DEFAULT_SETTINGS;

/**
 * Scan all browser tabs to sync active pinned tabs and schedule alarms for inactive ones.
 */
async function initializeAllTabs() {
  if (isInitialized) return;
  setInitialized(true);

  try {
    cachedSettings = await getSettings();
    await initializeLifecycle(cachedSettings);
    await restoreState();

    if (isBrowserStartup) {
      setBrowserStartup(false);
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    const previousActivePinned = cachedSettings.persistPinnedTabs
      ? await getActivePinnedTabs()
      : {};
    const previousPinnedUrls = new Set(
      Object.values(previousActivePinned).map((e) => normalizeUrl(e.url)),
    );

    const tabs = await chrome.tabs.query({});
    windowTabsMap.clear();
    tabStateCache.clear();

    for (const tab of tabs) {
      if (tab.id !== undefined && tab.windowId !== undefined) {
        if (!windowTabsMap.has(tab.windowId)) windowTabsMap.set(tab.windowId, new Set());
        windowTabsMap.get(tab.windowId)!.add(tab.id);
        tabStateCache.set(tab.id, {
          pinned: tab.pinned,
          discarded: tab.discarded,
          windowId: tab.windowId,
        });
      }
    }

    let lastFocusedId: number | undefined;
    try {
      const lastFocused = await chrome.windows.getLastFocused();
      lastFocusedId = lastFocused.id;
      setLastFocusedWindowId(lastFocusedId);
    } catch {}

    const openPinnedUrls = new Set<string>();
    const newMappings: Record<string, PinnedTabEntry> = {};

    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      const url = tab.url || tab.pendingUrl;
      if (tab.pinned && url) {
        if (url.startsWith("http://") || url.startsWith("https://")) {
          const norm = normalizeUrl(url);
          openPinnedUrls.add(norm);
          newMappings[tab.id.toString()] = { url, index: tab.index };
          if (!tab.active && !tab.discarded && cachedSettings.hibernatePinnedTabs) {
            if (tab.status === "complete") {
              chrome.tabs.discard(tab.id).catch(() => {});
            } else {
              pendingRecreationDiscards.set(tab.id, url);
            }
          }
        }
      }
      await updateTabAlarm(tab, lastFocusedId);
    }

    const restorePromises: Promise<void>[] = [];
    for (const url of previousPinnedUrls) {
      if (!openPinnedUrls.has(url)) {
        const originalEntry = Object.values(previousActivePinned).find(
          (e) => normalizeUrl(e.url) === url,
        );
        if (originalEntry) {
          const { url: originalUrl, index: originalIndex } = originalEntry;
          const promise = new Promise<void>((resolve) => {
            chrome.tabs.create(
              { url: originalUrl, pinned: true, active: false, index: originalIndex },
              (newTab) => {
                if (chrome.runtime.lastError) {
                  if (chrome.runtime.lastError.message?.includes("No current window")) {
                    chrome.windows.create({ url: originalUrl }, (newWindow) => {
                      if (newWindow?.tabs?.[0]?.id !== undefined) {
                        chrome.tabs.update(newWindow.tabs[0].id, { pinned: true }, (updatedTab) => {
                          if (updatedTab?.id) {
                            newMappings[updatedTab.id.toString()] = {
                              url: originalUrl,
                              index: updatedTab.index,
                            };
                          }
                          resolve();
                        });
                      } else resolve();
                    });
                  } else resolve();
                  return;
                }
                if (newTab?.id) {
                  newMappings[newTab.id.toString()] = { url: originalUrl, index: newTab.index };
                  pendingRecreationDiscards.set(newTab.id, originalUrl);
                }
                resolve();
              },
            );
          });
          restorePromises.push(promise);
        }
      }
    }

    await Promise.all(restorePromises);
    await chrome.storage.local.set({ tabstasis_active_pinned_tabs: newMappings });
    debouncedPersistState();
  } catch (error) {
    console.error("Error during initialization:", error);
  }
}

// Event Listeners

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.tabstasis_settings) {
    cachedSettings = changes.tabstasis_settings.newValue;
    updateSettings(cachedSettings);
    updateAllTabAlarms(true);
  }
});

chrome.windows.onFocusChanged.addListener(() => updateAllTabAlarms());
chrome.tabs.onActivated.addListener(() => updateAllTabAlarms());

let sidePanelPort: chrome.runtime.Port | null = null;
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "sidepanel") {
    sidePanelPort = port;
    port.onDisconnect.addListener(() => {
      sidePanelPort = null;
    });
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "open_bookmarks_sidebar") {
    if (cachedSettings.enableSidebar === false) return;
    if (sidePanelPort) {
      sidePanelPort.postMessage({ action: "close_sidebar" });
    } else {
      chrome.windows.getCurrent((currentWindow) => {
        if (currentWindow?.id !== undefined) {
          chrome.sidePanel.open({ windowId: currentWindow.id }).catch(console.error);
        }
      });
    }
  }
});

chrome.tabs.onCreated.addListener(handleTabCreated);
chrome.tabs.onUpdated.addListener(handleTabUpdated);
chrome.tabs.onRemoved.addListener(handleTabRemoved);
chrome.alarms.onAlarm.addListener(handleAlarm);

chrome.tabs.onAttached.addListener((tabId, attachInfo) => {
  if (!windowTabsMap.has(attachInfo.newWindowId))
    windowTabsMap.set(attachInfo.newWindowId, new Set());
  windowTabsMap.get(attachInfo.newWindowId)!.add(tabId);
  const state = tabStateCache.get(tabId);
  if (state) state.windowId = attachInfo.newWindowId;
  debouncedPersistState();
});

chrome.tabs.onDetached.addListener((tabId, detachInfo) => {
  const tabsInWindow = windowTabsMap.get(detachInfo.oldWindowId);
  if (tabsInWindow) {
    tabsInWindow.delete(tabId);
    if (tabsInWindow.size === 0) windowTabsMap.delete(detachInfo.oldWindowId);
  }
  debouncedPersistState();
});

chrome.tabs.onMoved.addListener((tabId, moveInfo) =>
  handlePinnedTabMove(tabId, moveInfo.toIndex, cachedSettings),
);

chrome.tabs.onReplaced.addListener(async (addedTabId, removedTabId) => {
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
    if (windows.length === 1) await initializeAllTabs();
  } catch {}
});

chrome.windows.onRemoved.addListener(async () => {
  try {
    const windows = await chrome.windows.getAll();
    if (windows.length === 0) setInitialized(false);
  } catch {}
});

async function startExtension() {
  try {
    const windows = await chrome.windows.getAll();
    if (windows.length > 0) await initializeAllTabs();
  } catch {
    await initializeAllTabs();
  }
}

startExtension();
