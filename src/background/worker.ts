import {
  getSettings,
  getActivePinnedTabs,
  saveActivePinnedTab,
  removeActivePinnedTab,
  DEFAULT_SETTINGS,
  type Settings,
  type PinnedTabEntry,
} from "../storage";

const ALARM_PREFIX = "tabstasis-idle-";
let cachedSettings: Settings = DEFAULT_SETTINGS;
const pendingRecreationDiscards = new Map<number, string>();

// Synchronous in-memory window/tab cache
const windowTabsMap = new Map<number, Set<number>>();
interface TabState {
  pinned: boolean;
  discarded: boolean;
  windowId: number;
}
const tabStateCache = new Map<number, TabState>();
let isInitialized = false;
let isBrowserStartup = true;

function getAlarmName(tabId: number): string {
  return `${ALARM_PREFIX}${tabId}`;
}

function getTabIdFromAlarmName(name: string): number | null {
  if (name.startsWith(ALARM_PREFIX)) {
    const id = parseInt(name.substring(ALARM_PREFIX.length), 10);
    return isNaN(id) ? null : id;
  }
  return null;
}

/**
 * Checks if a hostname matches any entry in the exceptions list.
 */
function isHostExempt(url: string, exceptionsList: string[]): boolean {
  try {
    const urlObj = new URL(url);
    const host = urlObj.hostname.toLowerCase();

    return exceptionsList.some((domain) => {
      const cleanDomain = domain.trim().toLowerCase();
      if (!cleanDomain) return false;
      return host === cleanDomain || host.endsWith("." + cleanDomain);
    });
  } catch {
    return false;
  }
}

/**
 * Determine if a tab is exempt from hibernation based on user configurations.
 */
async function isTabExempt(tab: chrome.tabs.Tab, lastFocusedWindowId?: number): Promise<boolean> {
  if (tab.id === undefined) return true;

  // Only manage tabs with valid HTTP/HTTPS URLs.
  if (!tab.url || (!tab.url.startsWith("http://") && !tab.url.startsWith("https://"))) {
    return true;
  }

  // 1. Handle hibernation-disabled checks (per tab type)
  if (!tab.pinned && !cachedSettings.hibernateRegularTabs) {
    return true;
  }
  if (tab.pinned && !cachedSettings.hibernatePinnedTabs) {
    return true;
  }

  // 2. Handle active tab exemption rules
  if (tab.active) {
    if (cachedSettings.exemptActiveOnlyFocused) {
      try {
        // Optimization: Use provided window ID if available to avoid redundant API call
        const focusedId = lastFocusedWindowId ?? (await chrome.windows.getLastFocused()).id;
        return tab.windowId === focusedId;
      } catch {
        return false;
      }
    }
    return true;
  }

  // 3. Audible check
  if (tab.audible && cachedSettings.exemptAudible) {
    return true;
  }

  // 4. Exceptions Whitelist check
  if (tab.url && isHostExempt(tab.url, cachedSettings.exceptionsList)) {
    return true;
  }

  return false;
}

/**
 * Update the idle alarm for a tab based on current exemption status.
 */
async function updateTabAlarm(tab: chrome.tabs.Tab, lastFocusedWindowId?: number, force = false) {
  if (tab.id === undefined) return;

  try {
    const exempt = await isTabExempt(tab, lastFocusedWindowId);
    const alarmName = getAlarmName(tab.id);
    if (exempt || tab.discarded) {
      await chrome.alarms.clear(alarmName);
    } else {
      // Check if an alarm already exists to avoid resetting the timer on every tab switch.
      // We only create a new alarm if one doesn't exist, or if we are forcing an update (e.g. timeout changed).
      const existingAlarm = await chrome.alarms.get(alarmName);
      if (!existingAlarm || force) {
        await chrome.alarms.create(alarmName, {
          delayInMinutes: cachedSettings.hibernationTimeout,
        });
      }
    }
  } catch (error) {
    console.error(`Error updating alarm for tab ${tab.id}:`, error);
  }
}

/**
 * Batch update alarms for all tabs, minimizing window API calls.
 * This is now debounced and processes tabs in parallel to prevent IPC flooding.
 * If force is true, the update runs immediately.
 */
let updateAlarmsTimer: any = null;
async function updateAllTabAlarms(force = false) {
  if (updateAlarmsTimer) {
    clearTimeout(updateAlarmsTimer);
    updateAlarmsTimer = null;
  }

  const performUpdate = async () => {
    try {
      const tabs = await chrome.tabs.query({});
      let lastFocusedId: number | undefined;
      try {
        const lastFocused = await chrome.windows.getLastFocused();
        lastFocusedId = lastFocused.id;
      } catch {
        // No focused window exists yet (e.g. on browser startup)
      }

      // Batch update all tabs in parallel to avoid sequential IPC bottlenecks
      await Promise.all(tabs.map((tab) => updateTabAlarm(tab, lastFocusedId, force)));
    } catch (error) {
      console.error("Error updating all tab alarms:", error);
    }
  };

  if (force) {
    await performUpdate();
  } else {
    updateAlarmsTimer = setTimeout(performUpdate, 150); // 150ms debounce
  }
}

/**
 * Helper to normalize URLs for duplicate comparison (ignores trailing slashes)
 */
function normalizeUrl(urlStr: string): string {
  try {
    const url = new URL(urlStr);
    return url.origin + url.pathname.replace(/\/$/, "");
  } catch {
    return urlStr;
  }
}

/**
 * Scan all browser tabs to sync active pinned tabs and schedule alarms for inactive ones.
 */
async function initializeAllTabs() {
  if (isInitialized) {
    console.log("Tab Stasis: Already initialized, skipping.");
    return;
  }
  isInitialized = true;

  try {
    // Initial settings load
    cachedSettings = await getSettings();

    // On browser startup, delay slightly to allow session restore to finish populating tabs list
    if (isBrowserStartup) {
      isBrowserStartup = false;
      console.log("Tab Stasis: Startup detected. Waiting 1500ms for session restore...");
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    // Get the active pinned mappings from the previous session
    const previousActivePinned = cachedSettings.persistPinnedTabs
      ? await getActivePinnedTabs()
      : {};
    console.log("Tab Stasis: Startup active pinned tabs from storage:", previousActivePinned);
    const previousPinnedUrls = new Set(
      Object.values(previousActivePinned).map((e) => normalizeUrl(e.url)),
    );
    console.log(
      "Tab Stasis: Normalized previous pinned URLs to restore:",
      Array.from(previousPinnedUrls),
    );

    const tabs = await chrome.tabs.query({});
    console.log(`Tab Stasis: Startup found ${tabs.length} open tabs in browser`);

    // Synchronously rebuild our window-tabs cache map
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
    } catch {
      // No focused window exists yet (e.g. on browser startup)
    }

    // Check which pinned URLs are currently open in Chrome
    const openPinnedUrls = new Set<string>();
    const newMappings: Record<string, PinnedTabEntry> = {};

    for (const tab of tabs) {
      if (tab.id === undefined) continue;

      // Track active pinned tabs
      const url = tab.url || tab.pendingUrl;
      if (tab.pinned && url) {
        if (url.startsWith("http://") || url.startsWith("https://")) {
          const norm = normalizeUrl(url);
          openPinnedUrls.add(norm);
          newMappings[tab.id.toString()] = { url, index: tab.index };
          console.log(`Tab Stasis: Tracking active pinned tab ${tab.id} -> ${url}`);

          // Hibernate inactive pinned tabs on startup if hibernation is enabled for pinned tabs
          if (!tab.active && !tab.discarded && cachedSettings.hibernatePinnedTabs) {
            if (tab.status === "complete") {
              try {
                await chrome.tabs.discard(tab.id);
                console.log(`Tab Stasis: Discarded pinned tab ${tab.id} on startup`);
              } catch (err) {
                console.error(`Failed to discard pinned tab ${tab.id} on startup:`, err);
              }
            } else {
              pendingRecreationDiscards.set(tab.id, url);
            }
          }
        }
      }

      await updateTabAlarm(tab, lastFocusedId);
    }

    console.log("Tab Stasis: Currently open pinned URLs in browser:", Array.from(openPinnedUrls));

    const restorePromises: Promise<void>[] = [];

    // Restore any pinned tabs from the previous session that Chrome failed to reopen
    for (const url of previousPinnedUrls) {
      if (!openPinnedUrls.has(url)) {
        console.log(`Tab Stasis: Restoring lost pinned tab on startup: ${url}`);
        const originalEntry = Object.values(previousActivePinned).find(
          (e) => normalizeUrl(e.url) === url,
        );
        if (originalEntry) {
          const { url: originalUrl, index: originalIndex } = originalEntry;
          const promise = new Promise<void>((resolve) => {
            chrome.tabs.create(
              {
                url: originalUrl,
                pinned: true,
                active: false,
                index: originalIndex,
              },
              (newTab) => {
                if (chrome.runtime.lastError) {
                  if (chrome.runtime.lastError.message?.includes("No current window")) {
                    console.log(
                      `Tab Stasis: No window available for startup restore. Creating window for: ${originalUrl}`,
                    );
                    chrome.windows.create({ url: originalUrl }, (newWindow) => {
                      if (chrome.runtime.lastError) {
                        console.error(
                          "Failed to create window on startup:",
                          chrome.runtime.lastError.message,
                        );
                        resolve();
                        return;
                      }
                      if (newWindow && newWindow.tabs && newWindow.tabs.length > 0) {
                        const newTabId = newWindow.tabs[0].id;
                        if (newTabId !== undefined) {
                          chrome.tabs.update(newTabId, { pinned: true }, (updatedTab) => {
                            if (chrome.runtime.lastError) {
                              console.error(
                                "Failed to pin tab on startup:",
                                chrome.runtime.lastError.message,
                              );
                              resolve();
                              return;
                            }
                            if (updatedTab && updatedTab.id) {
                              newMappings[updatedTab.id.toString()] = {
                                url: originalUrl,
                                index: updatedTab.index,
                              };
                            }
                            resolve();
                          });
                        } else {
                          resolve();
                        }
                      } else {
                        resolve();
                      }
                    });
                  } else {
                    console.error(
                      "Failed to restore pinned tab:",
                      chrome.runtime.lastError.message,
                    );
                    resolve();
                  }
                  return;
                }
                if (newTab && newTab.id) {
                  newMappings[newTab.id.toString()] = { url: originalUrl, index: newTab.index };
                  pendingRecreationDiscards.set(newTab.id, originalUrl);
                  console.log(
                    `Tab Stasis: Successfully restored tab ${newTab.id} -> ${originalUrl}`,
                  );
                }
                resolve();
              },
            );
          });
          restorePromises.push(promise);
          // Avoid recreating duplicates if there were multiple records
          openPinnedUrls.add(url);
        }
      }
    }

    // Wait for all restorations to finish before writing the new mappings to storage
    await Promise.all(restorePromises);

    await chrome.storage.local.set({ tabstasis_active_pinned_tabs: newMappings });
  } catch (error) {
    console.error("Error during Tab Stasis initialization:", error);
  }
}

// Keep cached settings in sync with storage
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.tabstasis_settings) {
    cachedSettings = changes.tabstasis_settings.newValue;
    updateAllTabAlarms(true);
  }
});

// Window focus changed listener
chrome.windows.onFocusChanged.addListener(() => updateAllTabAlarms());

// Tab activated listener
chrome.tabs.onActivated.addListener(() => updateAllTabAlarms());

// Port tracking for bookmarks sidebar open state
let sidePanelPort: chrome.runtime.Port | null = null;

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "sidepanel") {
    sidePanelPort = port;
    port.onDisconnect.addListener(() => {
      sidePanelPort = null;
      console.log("Tab Stasis: Side panel port disconnected (closed)");
    });
  }
});

// Keyboard shortcut command listener to toggle/open bookmarks sidebar
chrome.commands.onCommand.addListener((command) => {
  if (command === "open_bookmarks_sidebar") {
    if (cachedSettings.enableSidebar === false) {
      console.log("Tab Stasis: Bookmarks Sidebar is disabled in settings, ignoring command.");
      return;
    }

    if (sidePanelPort) {
      // Side panel is open. Post close request.
      sidePanelPort.postMessage({ action: "close_sidebar" });
      console.log("Tab Stasis: Requested side panel to close via keyboard shortcut");
    } else {
      // Side panel is closed. Open it synchronously inside user gesture callback.
      chrome.windows.getCurrent((currentWindow) => {
        if (chrome.runtime.lastError) {
          console.error(
            "Tab Stasis: Failed to get current window:",
            chrome.runtime.lastError.message,
          );
          return;
        }
        if (currentWindow && currentWindow.id !== undefined) {
          chrome.sidePanel
            .open({ windowId: currentWindow.id })
            .then(() => {
              console.log("Tab Stasis: Opened side panel via keyboard shortcut");
            })
            .catch((err) => {
              console.error("Tab Stasis: Failed to open side panel:", err);
            });
        }
      });
    }
  }
});

// Dynamic New Tab redirect logic
async function handleNewTabRedirect(tabId: number, url?: string, pendingUrl?: string) {
  if (!cachedSettings.newTabEnabled) return;

  const targetUrl = url || pendingUrl;
  if (
    targetUrl === "chrome://newtab/" ||
    targetUrl === "about:newtab" ||
    targetUrl === "chrome://startpageshared/"
  ) {
    try {
      await chrome.tabs.update(tabId, { url: chrome.runtime.getURL("newtab/newtab.html") });
      console.log(`Tab Stasis: Redirected tab ${tabId} to custom dashboard`);
    } catch (err) {
      console.error("Tab Stasis: Failed to redirect new tab:", err);
    }
  }
}

// Synchronous cache update listeners
chrome.tabs.onCreated.addListener((tab) => {
  if (tab.id !== undefined && tab.windowId !== undefined) {
    if (!windowTabsMap.has(tab.windowId)) {
      windowTabsMap.set(tab.windowId, new Set());
    }
    windowTabsMap.get(tab.windowId)!.add(tab.id);
    tabStateCache.set(tab.id, {
      pinned: tab.pinned || false,
      discarded: tab.discarded || false,
      windowId: tab.windowId,
    });

    // Check for new tab redirect
    handleNewTabRedirect(tab.id, tab.url, tab.pendingUrl);
  }
});

chrome.tabs.onAttached.addListener((tabId, attachInfo) => {
  if (!windowTabsMap.has(attachInfo.newWindowId)) {
    windowTabsMap.set(attachInfo.newWindowId, new Set());
  }
  windowTabsMap.get(attachInfo.newWindowId)!.add(tabId);
  const state = tabStateCache.get(tabId);
  if (state) {
    state.windowId = attachInfo.newWindowId;
  }
});

chrome.tabs.onDetached.addListener((tabId, detachInfo) => {
  const tabsInWindow = windowTabsMap.get(detachInfo.oldWindowId);
  if (tabsInWindow) {
    tabsInWindow.delete(tabId);
    if (tabsInWindow.size === 0) {
      windowTabsMap.delete(detachInfo.oldWindowId);
    }
  }
});

chrome.tabs.onMoved.addListener(async (tabId, moveInfo) => {
  if (!cachedSettings.persistPinnedTabs) return;
  try {
    const activePinned = await getActivePinnedTabs();
    const entry = activePinned[tabId.toString()];
    if (entry) {
      await saveActivePinnedTab(tabId, entry.url, moveInfo.toIndex);
    }
  } catch (err) {
    console.error("Error updating pinned tab index on move:", err);
  }
});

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

  // Migrate discard tracking if present
  if (pendingRecreationDiscards.has(removedTabId)) {
    const url = pendingRecreationDiscards.get(removedTabId)!;
    pendingRecreationDiscards.delete(removedTabId);
    pendingRecreationDiscards.set(addedTabId, url);
  }

  // Update storage if a pinned tab baseline was tracked for the removed ID
  if (cachedSettings.persistPinnedTabs) {
    try {
      const activePinned = await getActivePinnedTabs();
      const baselineEntry = activePinned[removedTabId.toString()];
      if (baselineEntry) {
        await removeActivePinnedTab(removedTabId);
        await saveActivePinnedTab(addedTabId, baselineEntry.url, baselineEntry.index);
        console.log(
          `Tab Stasis: Migrated pinned tab baseline from ${removedTabId} to ${addedTabId}`,
        );
      }
    } catch (err) {
      console.error("Error migrating pinned tab on replace:", err);
    }
  }
});

// Tab updated listener (URL loaded, pinned status change, audible status change, discard status change)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  try {
    tabStateCache.set(tabId, {
      pinned: tab.pinned || false,
      discarded: tab.discarded || false,
      windowId: tab.windowId,
    });

    // Handle dynamic new tab redirect
    if (changeInfo.url) {
      handleNewTabRedirect(tabId, changeInfo.url);
    }

    if (tab.pinned || pendingRecreationDiscards.has(tabId)) {
      console.log(`Tab Stasis onUpdated [Tab ${tabId}]:`, {
        status: changeInfo.status,
        url: changeInfo.url,
        tabUrl: tab.url,
        pending: pendingRecreationDiscards.has(tabId),
        discarded: tab.discarded,
      });
    }

    // 1. Handle pinned state detection and baseline registration
    if (changeInfo.pinned !== undefined || changeInfo.url !== undefined) {
      if (tab.pinned && tab.url) {
        const url = tab.url;
        if (url.startsWith("http://") || url.startsWith("https://")) {
          if (cachedSettings.persistPinnedTabs) {
            await saveActivePinnedTab(tabId, url, tab.index);
          }
        }
      } else if (changeInfo.pinned === false) {
        // Tab was manually unpinned, remove baseline tracking for this tab instance
        await removeActivePinnedTab(tabId);
      }
    }

    // 2. Handle hibernation alarms
    if (
      changeInfo.audible !== undefined ||
      changeInfo.status === "complete" ||
      changeInfo.pinned !== undefined ||
      changeInfo.discarded !== undefined
    ) {
      await updateTabAlarm(tab);
    }

    // 3. Handle immediate discard for recreated pinned tabs
    if (pendingRecreationDiscards.has(tabId)) {
      const targetUrl = pendingRecreationDiscards.get(tabId);

      // If the tab was discarded prematurely (e.g. by Chrome or another process)
      // and it doesn't have its URL yet, we might have an about:blank hibernation.
      if (
        changeInfo.discarded === true &&
        (!tab.url || tab.url === "" || tab.url === "about:blank")
      ) {
        console.warn(
          `Tab Stasis [Tab ${tabId}]: Prematurely discarded before URL was loaded! Target: ${targetUrl}`,
        );
      }

      if (changeInfo.status === "complete") {
        console.log(
          `Tab Stasis [Tab ${tabId}]: status=complete, targetUrl=${targetUrl}, currentUrl=${tab.url}`,
        );

        // Ensure the tab has navigated away from initial empty states before discarding
        if (tab.url && tab.url !== "" && tab.url !== "about:blank") {
          console.log(
            `Tab Stasis [Tab ${tabId}]: URL is valid (${tab.url}), proceeding with discard.`,
          );
          pendingRecreationDiscards.delete(tabId);
          // Only discard if the user hasn't made it active in the meantime
          if (!tab.active && !tab.discarded) {
            try {
              const discardedTab = await chrome.tabs.discard(tabId);
              console.log(`Tab Stasis: Successfully discarded recreated tab ${tabId} (${tab.url})`);
              if (discardedTab) {
                await updateTabAlarm(discardedTab);
              }
            } catch (err) {
              console.error(`Failed to immediately discard recreated tab ${tabId}:`, err);
            }
          }
        } else {
          console.log(
            `Tab Stasis [Tab ${tabId}]: URL is still empty or about:blank. Waiting for next update.`,
          );
        }
      }
    }
  } catch (error) {
    console.error("Error in onUpdated listener:", error);
  }
});

// Tab removed listener
chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  try {
    // Synchronously analyze the state of the window before yielding to any await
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
            if (!state.discarded) {
              allRemainingWereDiscarded = false;
            }
            if (!state.pinned) {
              allRemainingArePinned = false;
            }
          } else {
            allRemainingWereDiscarded = false;
            allRemainingArePinned = false;
          }
        }
      }
    }

    pendingRecreationDiscards.delete(tabId);
    await chrome.alarms.clear(getAlarmName(tabId));

    // Update synchronous cache
    if (tabsInWindow) {
      tabsInWindow.delete(tabId);
      if (tabsInWindow.size === 0) {
        windowTabsMap.delete(windowId);
      }
    }
    tabStateCache.delete(tabId);

    // Check if the tab was registered as active pinned
    const activePinned = await getActivePinnedTabs();
    const baselineEntry = activePinned[tabId.toString()];
    const baselineUrl = baselineEntry?.url;
    const baselineIndex = baselineEntry?.index ?? 0;

    // Query actual tabs to see what Chrome thinks is left IN REAL TIME
    const actualRemainingTabs = await chrome.tabs.query({ windowId: windowId });
    // Filter for non-pinned tabs to see if there's anything else "real" left
    const remainingNonPinned = actualRemainingTabs.filter((t) => !t.pinned);

    console.log(`Tab Stasis onRemoved [Tab ${tabId}]:`, {
      baselineUrl,
      isWindowClosing: removeInfo.isWindowClosing,
      actualRemainingCount: actualRemainingTabs.length,
      remainingNonPinnedCount: remainingNonPinned.length,
      remainingPinnedCount: actualRemainingTabs.length - remainingNonPinned.length,
    });

    // Bug fix: when the last non-pinned tab is closed and active pinned tabs remain,
    // activate a pinned tab so Chrome doesn't close the window. If all pinned tabs are
    // hibernated, close the window explicitly (no visible content to show).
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
          if (activeTab && activeTab.id !== undefined) {
            chrome.tabs.update(activeTab.id, { active: true }).catch(console.error);
          }
        }
      }
    }

    if (baselineUrl && cachedSettings.persistPinnedTabs) {
      // If the window is closing, or there are NO tabs left, we should let it close.
      const isWindowClosing = removeInfo.isWindowClosing || actualRemainingTabs.length === 0;

      if (isWindowClosing) {
        console.log(
          `Tab Stasis: Window ${removeInfo.windowId} is closing. Retaining baseline for: ${baselineUrl}`,
        );
        return;
      }

      // If no non-pinned tabs remain and all remaining pinned tabs are hibernated,
      // the user has closed the last visible tab — close the window instead of recreating.
      if (remainingCount > 0 && allRemainingArePinned && allRemainingWereDiscarded) {
        console.log(
          `Tab Stasis: No visible tabs remain after closing ${baselineUrl}. Closing window.`,
        );
        chrome.windows.remove(windowId).catch(console.error);
        return;
      }

      // Safe to recreate the tab in the active window immediately
      console.log(
        `Tab Stasis: Window ${removeInfo.windowId} is NOT closing. Recreating tab immediately for baseline: ${baselineUrl}`,
      );

      // If the window only has hibernated/inactive pinned tabs left, open a New Tab Page as active
      // to prevent Chrome from forcing focus onto another inactive/hibernated pinned tab.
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
            console.log(
              `Tab Stasis: Target window ${removeInfo.windowId} was closed during async gap. Retrying in default window...`,
            );
            // Retry without specifying windowId
            chrome.tabs.create(
              {
                url: baselineUrl,
                pinned: true,
                active: false,
                index: baselineIndex,
              },
              (retryTab) => {
                if (chrome.runtime.lastError) {
                  if (chrome.runtime.lastError.message?.includes("No current window")) {
                    console.log(
                      "Tab Stasis: No open windows found. Creating a new window for the pinned tab...",
                    );
                    chrome.windows.create({ url: baselineUrl }, (newWindow) => {
                      if (chrome.runtime.lastError) {
                        console.error("Failed to create window:", chrome.runtime.lastError.message);
                        return;
                      }
                      if (newWindow && newWindow.tabs && newWindow.tabs.length > 0) {
                        const newTabId = newWindow.tabs[0].id;
                        if (newTabId !== undefined) {
                          chrome.tabs.update(newTabId, { pinned: true }, (updatedTab) => {
                            if (chrome.runtime.lastError) {
                              console.error(
                                "Failed to pin tab in new window:",
                                chrome.runtime.lastError.message,
                              );
                              return;
                            }
                            if (updatedTab && updatedTab.id) {
                              pendingRecreationDiscards.set(updatedTab.id, baselineUrl);
                              removeActivePinnedTab(tabId).catch(console.error);
                              saveActivePinnedTab(
                                updatedTab.id,
                                baselineUrl,
                                updatedTab.index,
                              ).catch(console.error);
                            }
                          });
                        }
                      }
                    });
                  } else {
                    console.error(
                      "Failed to recreate pinned tab:",
                      chrome.runtime.lastError.message,
                    );
                  }
                  return;
                }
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

// Alarm firing listener
chrome.alarms.onAlarm.addListener(async (alarm) => {
  const tabId = getTabIdFromAlarmName(alarm.name);
  if (tabId === null) return;

  try {
    const tab = await chrome.tabs.get(tabId);
    const exempt = await isTabExempt(tab);
    if (!exempt && !tab.discarded) {
      await chrome.tabs.discard(tabId);
      console.log(`Tab Stasis: Discarded inactive tab ${tabId} (${tab.url})`);
    }
  } catch (error) {
    console.log(
      `Tab Stasis: Tried to process alarm for tab ${tabId} but tab was unavailable:`,
      error,
    );
  }
});

// Window lifecycle listeners to manage initialization flag and startup trigger
chrome.windows.onCreated.addListener(async () => {
  try {
    const windows = await chrome.windows.getAll();
    if (windows.length === 1) {
      console.log("Tab Stasis: First window created. Initializing/restoring tabs...");
      await initializeAllTabs();
    }
  } catch (error) {
    console.error("Error in chrome.windows.onCreated listener:", error);
  }
});

chrome.windows.onRemoved.addListener(async () => {
  try {
    const windows = await chrome.windows.getAll();
    if (windows.length === 0) {
      console.log("Tab Stasis: All windows closed. Resetting initialization flag.");
      isInitialized = false;
    }
  } catch (error) {
    console.error("Error in chrome.windows.onRemoved listener:", error);
  }
});

/**
 * Safe startup sequence waiting for a browser window to be available
 */
async function startExtension() {
  try {
    const windows = await chrome.windows.getAll();
    if (windows.length > 0) {
      await initializeAllTabs();
    }
  } catch (error) {
    console.error("Error starting extension:", error);
    await initializeAllTabs(); // fallback
  }
}

// Run startup extension check
startExtension();
