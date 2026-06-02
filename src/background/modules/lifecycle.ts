import {
  getActivePinnedTabs,
  saveActivePinnedTab,
  removeActivePinnedTab,
  DEFAULT_SETTINGS,
  type Settings,
} from "../../storage";
import {
  windowTabsMap,
  tabStateCache,
  pendingRecreationDiscards,
  debouncedPersistState,
} from "./state";
import { updateTabAlarm, setCachedSettings, isTabExempt } from "./hibernation";
import { getAlarmName, getTabIdFromAlarmName } from "./utils";
import { handleNewTabRedirect } from "./navigation";

let cachedSettings: Settings = DEFAULT_SETTINGS;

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
    handleNewTabRedirect(tab.id, cachedSettings, tab.url, tab.pendingUrl);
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

    if (changeInfo.url) handleNewTabRedirect(tabId, cachedSettings, changeInfo.url);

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

/**
 * Manage automatic window closing if only discarded/pinned tabs remain.
 */
async function manageWindowClosing(windowId: number, removedTabId: number) {
  const tabsInWindow = windowTabsMap.get(windowId);
  if (!tabsInWindow) return;

  let allRemainingWereDiscarded = true;
  let remainingCount = 0;

  for (const id of tabsInWindow) {
    if (id !== removedTabId) {
      remainingCount++;
      const state = tabStateCache.get(id);
      if (!state?.discarded) {
        allRemainingWereDiscarded = false;
        break;
      }
    }
  }

  if (remainingCount > 0 && allRemainingWereDiscarded) {
    const actualTabs = await chrome.tabs.query({ windowId });
    // If no active (non-discarded) tabs left, close window to save resources
    if (actualTabs.every((t) => t.discarded)) {
      chrome.windows.remove(windowId).catch(() => {});
      return true;
    }
  }
  return false;
}

/**
 * Handle recreation of closed pinned tabs to maintain workspace baseline.
 */
async function recreatePinnedTab(
  windowId: number,
  url: string,
  index: number,
  originalTabId: number,
) {
  chrome.tabs.create(
    {
      url,
      pinned: true,
      active: false,
      windowId: windowId,
      index: index,
    },
    (newTab) => {
      if (chrome.runtime.lastError) {
        // Retry without windowId if window is potentially gone
        chrome.tabs.create({ url, pinned: true, active: false, index }, (retryTab) => {
          if (retryTab?.id) {
            finalizePinnedRecreation(originalTabId, retryTab.id, url, retryTab.index);
          }
        });
        return;
      }
      if (newTab?.id) {
        finalizePinnedRecreation(originalTabId, newTab.id, url, newTab.index);
      }
    },
  );
}

function finalizePinnedRecreation(oldId: number, newId: number, url: string, index: number) {
  pendingRecreationDiscards.set(newId, url);
  removeActivePinnedTab(oldId).catch(console.error);
  saveActivePinnedTab(newId, url, index).catch(console.error);
}

export async function handleTabRemoved(tabId: number, removeInfo: chrome.tabs.TabRemoveInfo) {
  try {
    const windowId = removeInfo.windowId;

    // 1. Cleanup local state
    pendingRecreationDiscards.delete(tabId);
    await chrome.alarms.clear(getAlarmName(tabId));

    const tabsInWindow = windowTabsMap.get(windowId);
    if (tabsInWindow) {
      tabsInWindow.delete(tabId);
      if (tabsInWindow.size === 0) windowTabsMap.delete(windowId);
    }
    tabStateCache.delete(tabId);
    debouncedPersistState();

    // 2. Check for pinned tab recreation
    const activePinned = await getActivePinnedTabs();
    const baselineEntry = activePinned[tabId.toString()];

    if (baselineEntry && cachedSettings.persistPinnedTabs && !removeInfo.isWindowClosing) {
      const actualRemainingTabs = await chrome.tabs.query({ windowId });
      if (actualRemainingTabs.length > 0) {
        await recreatePinnedTab(windowId, baselineEntry.url, baselineEntry.index, tabId);

        // Ensure at least one tab is active
        if (!actualRemainingTabs.some((t) => t.active)) {
          const firstId = actualRemainingTabs[0].id;
          if (firstId !== undefined) chrome.tabs.update(firstId, { active: true }).catch(() => {});
        }
        return;
      }
    }

    // 3. Handle window auto-close logic
    if (!removeInfo.isWindowClosing) {
      await manageWindowClosing(windowId, tabId);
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
