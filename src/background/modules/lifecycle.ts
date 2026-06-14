import {
  getActivePinnedTabs,
  saveActivePinnedTab,
  removeActivePinnedTab,
  type Settings,
  type TabState,
} from "../../storage";
import { normalizeUrl, isWebUrl } from "../../utils";
import {
  windowTabsMap,
  tabStateCache,
  pendingRecreationDiscards,
  debouncedPersistState,
  cachedSettings,
  setCachedSettings,
} from "./state";
import { updateTabAlarm, isTabExempt } from "./hibernation";
import { getAlarmName, getTabIdFromAlarmName } from "./utils";
import { handleNewTabRedirect } from "./navigation";

const pendingActivationUpdates = new Map<number, ReturnType<typeof setTimeout>>();
const justUndiscardedTabs = new Set<number>();

function logLifecycleTrace(event: string, details: Record<string, unknown>) {
  console.debug(`beautabs:lifecycle:${event}`, details);
}

export async function initializeLifecycle(settings: Settings) {
  setCachedSettings(settings);
}

export function updateSettings(settings: Settings) {
  setCachedSettings(settings);
}

export async function handleTabCreated(tab: chrome.tabs.Tab) {
  if (tab.id === undefined || tab.windowId === undefined) {
    return;
  }

  if (!windowTabsMap.has(tab.windowId)) {
    windowTabsMap.set(tab.windowId, new Set());
  }
  windowTabsMap.get(tab.windowId)!.add(tab.id);
  tabStateCache.set(tab.id, {
    pinned: tab.pinned || false,
    discarded: tab.discarded || false,
    active: tab.active || false,
    windowId: tab.windowId,
  });
  handleNewTabRedirect(tab.id, cachedSettings, tab.url, tab.pendingUrl);

  const url = tab.url || tab.pendingUrl;
  console.debug("beautabs: handleTabCreated", { id: tab.id, pinned: tab.pinned, url });
  if (tab.pinned && url && isWebUrl(url)) {
    if (cachedSettings.persistPinnedTabs) {
      console.debug("beautabs: saving active pinned tab on creation", { id: tab.id, url });
      await saveActivePinnedTab(tab.id, url, tab.index);
    }
  }

  debouncedPersistState();
}

export async function handleTabUpdated(
  tabId: number,
  changeInfo: chrome.tabs.TabChangeInfo,
  tab: chrome.tabs.Tab,
) {
  try {
    const previousState = tabStateCache.get(tabId);
    if (
      changeInfo.discarded === false ||
      (previousState?.discarded === true && tab.discarded === false)
    ) {
      justUndiscardedTabs.add(tabId);
      setTimeout(() => justUndiscardedTabs.delete(tabId), 1000);
    }

    tabStateCache.set(tabId, {
      pinned: tab.pinned || false,
      discarded: tab.discarded || false,
      active: tab.active || false,
      windowId: tab.windowId,
    });

    if (changeInfo.url) handleNewTabRedirect(tabId, cachedSettings, changeInfo.url);

    if (changeInfo.pinned !== undefined || changeInfo.url !== undefined) {
      const url = tab.url || tab.pendingUrl;
      console.debug("beautabs: handleTabUpdated pinned/url change", {
        tabId,
        pinned: tab.pinned,
        url,
        changeInfo,
      });
      if (tab.pinned && url && isWebUrl(url)) {
        if (cachedSettings.persistPinnedTabs) {
          console.debug("beautabs: saving active pinned tab on update", { tabId, url });
          await saveActivePinnedTab(tabId, url, tab.index);
        }
      } else if (changeInfo.pinned === false) {
        console.debug("beautabs: unpin detected, checking if tab still exists", { tabId });
        setTimeout(async () => {
          try {
            const currentTab = await chrome.tabs.get(tabId);
            if (currentTab && !currentTab.pinned) {
              console.debug(
                "beautabs: tab still exists and is unpinned, removing from active pinned",
                { tabId },
              );
              await removeActivePinnedTab(tabId);
            }
          } catch {
            console.debug(
              "beautabs: tab no longer exists (closed), keeping baseline for recreation",
              { tabId },
            );
          }
        }, 150);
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

function isTrackedAsHibernated(tabId: number) {
  return (
    pendingRecreationDiscards.has(tabId) ||
    tabStateCache.get(tabId)?.discarded === true ||
    justUndiscardedTabs.has(tabId)
  );
}

function getRemainingTrackedTabs(windowId: number, removedTabId: number) {
  const tabsInWindow = windowTabsMap.get(windowId);
  if (!tabsInWindow) return [];

  const remainingTabs: Array<{ tabId: number; state: TabState }> = [];
  for (const id of tabsInWindow) {
    if (id === removedTabId) continue;
    const state = tabStateCache.get(id);
    if (state) remainingTabs.push({ tabId: id, state });
  }

  return remainingTabs;
}

function onlyDormantPinnedTabsRemain(remainingTabs: Array<{ tabId: number; state: TabState }>) {
  return (
    remainingTabs.length > 0 &&
    remainingTabs.every(({ tabId, state }) => state.pinned && isTrackedAsHibernated(tabId))
  );
}

function onlyPinnedTabsRemain(remainingTabs: Array<{ tabId: number; state: TabState }>) {
  return remainingTabs.length > 0 && remainingTabs.every(({ state }) => state.pinned);
}

async function getSettledRemainingTabs(windowId: number) {
  const actualRemainingTabs = await chrome.tabs.query({ windowId });
  const onlyPinnedTabsRemainInWindow =
    actualRemainingTabs.length > 0 && actualRemainingTabs.every((tab) => tab.pinned);
  return { actualRemainingTabs, onlyPinnedTabsRemainInWindow };
}

async function ensureReplacementTabActive(
  windowId: number,
  replacementTab: chrome.tabs.Tab | undefined,
) {
  if (replacementTab?.id === undefined) return;

  const activeTabs = await chrome.tabs.query({ windowId, active: true });
  if (!activeTabs.some((tab) => tab.id === replacementTab.id)) {
    await chrome.tabs.update(replacementTab.id, { active: true });
  }
}

function getTrackedDormantPinnedUrls(
  trackedTabIds: number[],
  activePinned: Awaited<ReturnType<typeof getActivePinnedTabs>>,
) {
  const trackedUrls = new Set<string>();

  for (const trackedTabId of trackedTabIds) {
    const baselineEntry = activePinned[trackedTabId.toString()];
    if (baselineEntry?.url) {
      trackedUrls.add(normalizeUrl(baselineEntry.url));
    }

    const pendingUrl = pendingRecreationDiscards.get(trackedTabId);
    if (pendingUrl) {
      trackedUrls.add(normalizeUrl(pendingUrl));
    }
  }

  return trackedUrls;
}

async function rehibernateTrackedPinnedTabs(
  windowId: number,
  trackedTabIds: number[],
  trackedUrls: Set<string>,
) {
  if (trackedTabIds.length === 0 && trackedUrls.size === 0) return;

  const trackedIds = new Set(trackedTabIds);
  const tabs = await chrome.tabs.query({ windowId });

  for (const tab of tabs) {
    const candidateUrl = tab.url || tab.pendingUrl;
    const matchesTrackedUrl = candidateUrl ? trackedUrls.has(normalizeUrl(candidateUrl)) : false;
    const candidateTabId = tab.id;
    if (
      candidateTabId === undefined ||
      (!trackedIds.has(candidateTabId) && !matchesTrackedUrl) ||
      !tab.pinned ||
      tab.active ||
      tab.discarded
    ) {
      continue;
    }

    try {
      const discardedTab = await chrome.tabs.discard(candidateTabId);
      if (discardedTab) {
        await updateTabAlarm(discardedTab);
        logLifecycleTrace("tab-rehibernated", { windowId, tabId: candidateTabId });
      }
    } catch (error) {
      console.error(`Failed to rehibernate tab ${candidateTabId}:`, error);
    }
  }
}

export function handleTabActivated(activeInfo: chrome.tabs.TabActiveInfo) {
  const existingTimer = pendingActivationUpdates.get(activeInfo.windowId);
  if (existingTimer) clearTimeout(existingTimer);

  const timer = setTimeout(() => {
    pendingActivationUpdates.delete(activeInfo.windowId);

    const windowTabs = windowTabsMap.get(activeInfo.windowId);
    if (!windowTabs) return;

    for (const id of windowTabs) {
      const state = tabStateCache.get(id);
      if (state) state.active = id === activeInfo.tabId;
    }

    debouncedPersistState();
  }, 0);

  pendingActivationUpdates.set(activeInfo.windowId, timer);
}

async function recreatePinnedTab(
  windowId: number,
  url: string,
  index: number,
  originalTabId: number,
): Promise<void> {
  return new Promise<void>((resolve) => {
    chrome.tabs.create({ url, pinned: true, active: false, windowId, index }, (newTab) => {
      if (chrome.runtime.lastError) {
        // Retry with windowId in case the first attempt failed for a transient reason
        chrome.tabs.create({ url, pinned: true, active: false, windowId, index }, (retryTab) => {
          if (retryTab?.id) {
            finalizePinnedRecreation(originalTabId, retryTab.id, url, retryTab.index);
          }
          resolve();
        });
        return;
      }
      if (newTab?.id) {
        finalizePinnedRecreation(originalTabId, newTab.id, url, newTab.index);
      }
      resolve();
    });
  });
}

function finalizePinnedRecreation(oldId: number, newId: number, url: string, index: number) {
  pendingRecreationDiscards.set(newId, url);
  removeActivePinnedTab(oldId).catch(console.error);
  saveActivePinnedTab(newId, url, index).catch(console.error);
}

async function redirectFocusIfNeeded(
  actualRemainingTabs: chrome.tabs.Tab[],
  removedState?: TabState,
) {
  if (actualRemainingTabs.length === 0) return;

  const activeTab = actualRemainingTabs.find((tab) => tab.active);
  const awakePinnedTab = actualRemainingTabs.find(
    (tab) => tab.pinned && tab.id !== undefined && !isTrackedAsHibernated(tab.id),
  );
  const awakeTab =
    awakePinnedTab ||
    actualRemainingTabs.find((tab) => tab.id !== undefined && !isTrackedAsHibernated(tab.id));

  if (
    activeTab &&
    activeTab.id !== undefined &&
    isTrackedAsHibernated(activeTab.id) &&
    awakeTab?.id !== undefined
  ) {
    await chrome.tabs.update(awakeTab.id, { active: true }).catch(() => {});
    chrome.tabs.discard(activeTab.id).catch(() => {});
  } else if (
    removedState?.active &&
    removedState?.pinned &&
    activeTab &&
    !activeTab.pinned &&
    awakePinnedTab?.id !== undefined
  ) {
    await chrome.tabs.update(awakePinnedTab.id, { active: true }).catch(() => {});
  } else if (!activeTab) {
    const firstId = actualRemainingTabs[0].id;
    if (firstId !== undefined) {
      await chrome.tabs.update(firstId, { active: true }).catch(() => {});
    }
  }
}

export async function handleTabRemoved(tabId: number, removeInfo: chrome.tabs.TabRemoveInfo) {
  try {
    const windowId = removeInfo.windowId;
    const removedState = tabStateCache.get(tabId);
    const remainingTrackedTabs = getRemainingTrackedTabs(windowId, tabId);
    const hadOnlyDormantPinnedTabsRemaining = onlyDormantPinnedTabsRemain(remainingTrackedTabs);
    const hadOnlyTrackedPinnedTabsRemaining = onlyPinnedTabsRemain(remainingTrackedTabs);
    const trackedDormantPinnedTabIds = remainingTrackedTabs
      .filter(
        ({ tabId: trackedTabId, state }) => state.pinned && isTrackedAsHibernated(trackedTabId),
      )
      .map(({ tabId: trackedTabId }) => trackedTabId);
    const shouldFastTrackReplacement =
      !removeInfo.isWindowClosing &&
      removedState?.pinned === true &&
      hadOnlyDormantPinnedTabsRemaining;
    const clearAlarmPromise = chrome.alarms.clear(getAlarmName(tabId));
    const activePinnedPromise = cachedSettings.persistPinnedTabs
      ? getActivePinnedTabs()
      : Promise.resolve({} as Awaited<ReturnType<typeof getActivePinnedTabs>>);
    const remainingTabsPromise =
      !removeInfo.isWindowClosing && !shouldFastTrackReplacement
        ? getSettledRemainingTabs(windowId)
        : null;

    console.debug("beautabs: handleTabRemoved called", {
      tabId,
      removeInfo,
      removedState,
      shouldFastTrackReplacement,
      persistPinnedTabs: cachedSettings.persistPinnedTabs,
    });

    pendingRecreationDiscards.delete(tabId);

    const tabsInWindow = windowTabsMap.get(windowId);
    if (tabsInWindow) {
      tabsInWindow.delete(tabId);
      if (tabsInWindow.size === 0) windowTabsMap.delete(windowId);
    }
    tabStateCache.delete(tabId);
    debouncedPersistState();

    if (shouldFastTrackReplacement) {
      console.debug("beautabs: entering fast path");
      const replacementTab = await chrome.tabs.create({ windowId, active: true });
      await ensureReplacementTabActive(windowId, replacementTab);

      const activePinned = await activePinnedPromise;
      console.debug("beautabs: fast path activePinned", activePinned);
      const trackedDormantPinnedUrls = getTrackedDormantPinnedUrls(
        trackedDormantPinnedTabIds,
        activePinned,
      );
      const baselineEntry = activePinned[tabId.toString()];
      console.debug("beautabs: fast path baselineEntry", baselineEntry);
      if (baselineEntry) {
        console.debug("beautabs: recreating pinned tab", baselineEntry);
        await recreatePinnedTab(windowId, baselineEntry.url, baselineEntry.index, tabId);
        await ensureReplacementTabActive(windowId, replacementTab);
      }

      await rehibernateTrackedPinnedTabs(
        windowId,
        trackedDormantPinnedTabIds,
        trackedDormantPinnedUrls,
      );

      await clearAlarmPromise;
      logLifecycleTrace("replacement-created", {
        tabId,
        windowId,
        replacementTabId: replacementTab?.id,
        fastPath: true,
      });
      return;
    }

    const activePinned = await activePinnedPromise;
    console.debug("beautabs: slow path activePinned", activePinned);
    const trackedDormantPinnedUrls = getTrackedDormantPinnedUrls(
      trackedDormantPinnedTabIds,
      activePinned,
    );
    const baselineEntry = activePinned[tabId.toString()];
    const removedPinnedTab = removedState?.pinned || Boolean(baselineEntry);
    console.debug("beautabs: slow path removedPinnedTab check", {
      removedPinnedTab,
      baselineEntry,
    });

    logLifecycleTrace("tab-removed", {
      tabId,
      windowId,
      removedPinnedTab,
      removedState,
      baselineEntry,
      hadOnlyTrackedPinnedTabsRemaining,
      hadOnlyDormantPinnedTabsRemaining,
    });

    if (!removeInfo.isWindowClosing && removedPinnedTab) {
      const { actualRemainingTabs, onlyPinnedTabsRemainInWindow } = remainingTabsPromise
        ? await remainingTabsPromise
        : await getSettledRemainingTabs(windowId);

      const onlyDormantPinnedTabsRemainInWindow =
        onlyPinnedTabsRemainInWindow &&
        actualRemainingTabs.every(
          (tab) => tab.discarded || (tab.id !== undefined && pendingRecreationDiscards.has(tab.id)),
        );

      logLifecycleTrace("remaining-tabs", {
        tabId,
        windowId,
        actualRemainingTabs: actualRemainingTabs.map((tab) => ({
          id: tab.id,
          pinned: tab.pinned,
          active: tab.active,
          discarded: tab.discarded,
          url: tab.url,
        })),
        onlyPinnedTabsRemainInWindow,
        onlyDormantPinnedTabsRemainInWindow,
      });

      if (onlyDormantPinnedTabsRemainInWindow) {
        const replacementTab = await chrome.tabs.create({ windowId, active: true });
        await ensureReplacementTabActive(windowId, replacementTab);
        await clearAlarmPromise;

        if (baselineEntry && cachedSettings.persistPinnedTabs) {
          await recreatePinnedTab(windowId, baselineEntry.url, baselineEntry.index, tabId);
        }
        await rehibernateTrackedPinnedTabs(
          windowId,
          trackedDormantPinnedTabIds,
          trackedDormantPinnedUrls,
        );
        logLifecycleTrace("replacement-created", {
          tabId,
          windowId,
          replacementTabId: replacementTab?.id,
        });
        return;
      }

      if (baselineEntry && cachedSettings.persistPinnedTabs && actualRemainingTabs.length > 0) {
        await clearAlarmPromise;
        await recreatePinnedTab(windowId, baselineEntry.url, baselineEntry.index, tabId);
        await redirectFocusIfNeeded(actualRemainingTabs, removedState);
        return;
      }
    }

    await clearAlarmPromise;

    if (!removeInfo.isWindowClosing) {
      if (hadOnlyDormantPinnedTabsRemaining) {
        chrome.windows.remove(windowId).catch(() => {});
      } else {
        const actualRemainingTabs = await chrome.tabs.query({ windowId });
        await redirectFocusIfNeeded(actualRemainingTabs, removedState);
      }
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
