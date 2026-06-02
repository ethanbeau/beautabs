import {
  getSettings,
  getActivePinnedTabs,
  saveActivePinnedTab,
  removeActivePinnedTab,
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
} from "./modules/state";
import {
  updateTabAlarm,
  updateAllTabAlarms,
  setCachedSettings,
  isTabExempt,
} from "./modules/hibernation";
import { normalizeUrl, getAlarmName, getTabIdFromAlarmName } from "./modules/utils";
import { handlePinnedTabMove, handlePinnedTabReplace } from "./modules/pinned-tabs";
import { handleNewTabRedirect } from "./modules/navigation";

let cachedSettings: Settings = DEFAULT_SETTINGS;

/**
 * Scan all browser tabs to sync active pinned tabs and schedule alarms for inactive ones.
 */
async function initializeAllTabs() {
  if (isInitialized) {
    console.log("Tab Stasis: Already initialized, skipping.");
    return;
  }
  setInitialized(true);

  try {
    // Initial settings load
    cachedSettings = await getSettings();
    setCachedSettings(cachedSettings);

    // Restore state from session storage
    await restoreState();

    // On browser startup, delay slightly to allow session restore to finish
    if (isBrowserStartup) {
      setBrowserStartup(false);
      console.log("Tab Stasis: Startup detected. Waiting 1500ms for session restore...");
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    const previousActivePinned = cachedSettings.persistPinnedTabs
      ? await getActivePinnedTabs()
      : {};
    const previousPinnedUrls = new Set(
      Object.values(previousActivePinned).map((e) => normalizeUrl(e.url)),
    );

    const tabs = await chrome.tabs.query({});
    console.log(`Tab Stasis: Startup found ${tabs.length} open tabs in browser`);

    windowTabsMap.clear();
    tabStateCache.clear();
    for (const tab of tabs) {
      if (tab.id !== undefined && tab.windowId !== undefined) {
        if (!windowTabsMap.has(tab.windowId)) {
          windowTabsMap.set(tab.windowId, new Set());
        }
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
                      if (newWindow && newWindow.tabs && newWindow.tabs.length > 0) {
                        const newTabId = newWindow.tabs[0].id;
                        if (newTabId !== undefined) {
                          chrome.tabs.update(newTabId, { pinned: true }, (updatedTab) => {
                            if (updatedTab && updatedTab.id) {
                              newMappings[updatedTab.id.toString()] = {
                                url: originalUrl,
                                index: updatedTab.index,
                              };
                            }
                            resolve();
                          });
                        } else resolve();
                      } else resolve();
                    });
                  } else resolve();
                  return;
                }
                if (newTab && newTab.id) {
                  newMappings[newTab.id.toString()] = { url: originalUrl, index: newTab.index };
                  pendingRecreationDiscards.set(newTab.id, originalUrl);
                }
                resolve();
              },
            );
          });
          restorePromises.push(promise);
          openPinnedUrls.add(url);
        }
      }
    }

    await Promise.all(restorePromises);
    await chrome.storage.local.set({ tabstasis_active_pinned_tabs: newMappings });
    debouncedPersistState();
  } catch (error) {
    console.error("Error during Tab Stasis initialization:", error);
  }
}

// Listeners

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.tabstasis_settings) {
    cachedSettings = changes.tabstasis_settings.newValue;
    setCachedSettings(cachedSettings);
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
        if (currentWindow && currentWindow.id !== undefined) {
          chrome.sidePanel.open({ windowId: currentWindow.id }).catch(console.error);
        }
      });
    }
  }
});

chrome.tabs.onCreated.addListener((tab) => {
  if (tab.id !== undefined && tab.windowId !== undefined) {
    if (!windowTabsMap.has(tab.windowId)) windowTabsMap.set(tab.windowId, new Set());
    windowTabsMap.get(tab.windowId)!.add(tab.id);
    tabStateCache.set(tab.id, {
      pinned: tab.pinned || false,
      discarded: tab.discarded || false,
      windowId: tab.windowId,
    });
    handleNewTabRedirect(tab.id, tab.url, tab.pendingUrl);
    debouncedPersistState();
  }
});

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

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  try {
    tabStateCache.set(tabId, {
      pinned: tab.pinned || false,
      discarded: tab.discarded || false,
      windowId: tab.windowId,
    });

    if (changeInfo.url) handleNewTabRedirect(tabId, changeInfo.url);

    if (changeInfo.pinned !== undefined || changeInfo.url !== undefined) {
      if (
        tab.pinned &&
        tab.url &&
        (tab.url.startsWith("http://") || tab.url.startsWith("https://"))
      ) {
        if (cachedSettings.persistPinnedTabs) await saveActivePinnedTab(tabId, tab.url, tab.index);
      } else if (changeInfo.pinned === false) {
        await removeActivePinnedTab(tabId);
      }
    }

    if (
      changeInfo.audible !== undefined ||
      changeInfo.status === "complete" ||
      changeInfo.pinned !== undefined ||
      changeInfo.discarded !== undefined
    ) {
      await updateTabAlarm(tab);
    }

    if (pendingRecreationDiscards.has(tabId)) {
      if (
        changeInfo.status === "complete" &&
        tab.url &&
        tab.url !== "" &&
        tab.url !== "about:blank"
      ) {
        pendingRecreationDiscards.delete(tabId);
        if (!tab.active && !tab.discarded) {
          try {
            const discardedTab = await chrome.tabs.discard(tabId);
            if (discardedTab) await updateTabAlarm(discardedTab);
          } catch (err) {
            console.error(`Failed to immediately discard recreated tab ${tabId}:`, err);
          }
        }
      }
    }
    debouncedPersistState();
  } catch (error) {
    console.error("Error in onUpdated listener:", error);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  try {
    const windowId = removeInfo.windowId;
    const tabsInWindow = windowTabsMap.get(windowId);
    let allRemainingWereDiscarded = true;
    let allRemainingArePinned = true;
    let remainingCount = 0;

    if (tabsInWindow) {
      for (const id of tabsInWindow) {
        if (id !== tabId) {
          remainingCount++;
          const state = tabStateCache.get(id);
          if (state) {
            if (!state.discarded) allRemainingWereDiscarded = false;
            if (!state.pinned) allRemainingArePinned = false;
          } else {
            allRemainingWereDiscarded = false;
            allRemainingArePinned = false;
          }
        }
      }
    }

    pendingRecreationDiscards.delete(tabId);
    await chrome.alarms.clear(getAlarmName(tabId));

    if (tabsInWindow) {
      tabsInWindow.delete(tabId);
      if (tabsInWindow.size === 0) windowTabsMap.delete(windowId);
    }
    tabStateCache.delete(tabId);
    debouncedPersistState();

    const activePinned = await getActivePinnedTabs();
    const baselineEntry = activePinned[tabId.toString()];
    const baselineUrl = baselineEntry?.url;
    const baselineIndex = baselineEntry?.index ?? 0;

    const actualRemainingTabs = await chrome.tabs.query({ windowId: windowId });
    const remainingNonPinned = actualRemainingTabs.filter((t) => !t.pinned);

    if (
      !baselineUrl &&
      !removeInfo.isWindowClosing &&
      remainingNonPinned.length === 0 &&
      actualRemainingTabs.length > 0
    ) {
      if (allRemainingWereDiscarded) {
        chrome.windows.remove(windowId).catch(console.error);
      } else {
        const activePinnedTab = actualRemainingTabs.find((t) => t.pinned && !t.discarded);
        if (activePinnedTab && activePinnedTab.id !== undefined) {
          chrome.tabs.update(activePinnedTab.id, { active: true }).catch(console.error);
        } else {
          const activeTab = actualRemainingTabs.find((t) => t.active);
          if (activeTab && activeTab.id !== undefined)
            chrome.tabs.update(activeTab.id, { active: true }).catch(console.error);
        }
      }
    }

    if (baselineUrl && cachedSettings.persistPinnedTabs) {
      const isWindowClosing = removeInfo.isWindowClosing || actualRemainingTabs.length === 0;
      if (isWindowClosing) return;

      if (remainingCount > 0 && allRemainingArePinned && allRemainingWereDiscarded) {
        chrome.windows.remove(windowId).catch(console.error);
        return;
      }

      const hasActiveTab = actualRemainingTabs.some((t) => t.active);
      if (!hasActiveTab) {
        chrome.tabs.create({ windowId: removeInfo.windowId, active: true }, () => {
          chrome.tabs.query({ windowId: removeInfo.windowId }, (currentTabs) => {
            for (const tab of currentTabs) {
              if (
                tab.id !== undefined &&
                tab.pinned &&
                !tab.active &&
                !tab.discarded &&
                cachedSettings.hibernatePinnedTabs &&
                !pendingRecreationDiscards.has(tab.id)
              ) {
                chrome.tabs.discard(tab.id).catch(() => {});
              }
            }
          });
        });
      }

      chrome.tabs.create(
        {
          url: baselineUrl,
          pinned: true,
          active: false,
          windowId: removeInfo.windowId,
          index: baselineIndex,
        },
        (newTab) => {
          if (chrome.runtime.lastError) {
            chrome.tabs.create(
              { url: baselineUrl, pinned: true, active: false, index: baselineIndex },
              (retryTab) => {
                if (retryTab && retryTab.id) {
                  pendingRecreationDiscards.set(retryTab.id, baselineUrl);
                  removeActivePinnedTab(tabId).catch(console.error);
                  saveActivePinnedTab(retryTab.id, baselineUrl, retryTab.index).catch(
                    console.error,
                  );
                }
              },
            );
            return;
          }
          if (newTab && newTab.id) {
            pendingRecreationDiscards.set(newTab.id, baselineUrl);
            removeActivePinnedTab(tabId).catch(console.error);
            saveActivePinnedTab(newTab.id, baselineUrl, newTab.index).catch(console.error);
          }
        },
      );
    }
  } catch (error) {
    console.error("Error in onRemoved listener:", error);
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  const tabId = getTabIdFromAlarmName(alarm.name);
  if (tabId === null) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    const exempt = await isTabExempt(tab); // Note: isTabExempt needs to be imported or available
    if (!exempt && !tab.discarded) {
      await chrome.tabs.discard(tabId);
    }
  } catch {}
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
