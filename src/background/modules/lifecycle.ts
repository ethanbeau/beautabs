import {
  getSettings,
  getActivePinnedTabs,
  saveActivePinnedTab,
  removeActivePinnedTab,
  type Settings,
} from "../../storage";
import {
  windowTabsMap,
  tabStateCache,
  pendingRecreationDiscards,
  debouncedPersistState,
  isInitialized,
  isBrowserStartup,
  setBrowserStartup,
  restoreState,
} from "./state";
import {
  updateTabAlarm,
  updateAllTabAlarms,
  setCachedSettings,
  isTabExempt,
} from "./hibernation";
import { normalizeUrl, getAlarmName, getTabIdFromAlarmName } from "./utils";
import { handlePinnedTabMove, handlePinnedTabReplace } from "./pinned-tabs";
import { handleNewTabRedirect } from "./navigation";

let cachedSettings: Settings;

export async function initializeLifecycle(settings: Settings) {
  cachedSettings = settings;
  setCachedSettings(settings);
}

export function updateSettings(settings: Settings) {
  cachedSettings = settings;
  setCachedSettings(settings);
}

export async function handleTabCreated(tab: chrome.tabs.Tab) {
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
}

export async function handleTabUpdated(
  tabId: number,
  changeInfo: chrome.tabs.TabChangeInfo,
  tab: chrome.tabs.Tab,
) {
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
    console.error("Error in onUpdated handler:", error);
  }
}

export async function handleTabRemoved(tabId: number, removeInfo: chrome.tabs.TabRemoveInfo) {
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
    console.error("Error in onRemoved handler:", error);
  }
}

export async function handleAlarm(alarm: chrome.alarms.Alarm) {
  const tabId = getTabIdFromAlarmName(alarm.name);
  if (tabId === null) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    const exempt = await isTabExempt(tab);
    if (!exempt && !tab.discarded) {
      await chrome.tabs.discard(tabId);
    }
  } catch {}
}
