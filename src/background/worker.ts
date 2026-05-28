import {
  getSettings,
  saveSettings,
  getActivePinnedTabs,
  saveActivePinnedTab,
  removeActivePinnedTab,
  DEFAULT_SETTINGS,
  type Settings,
} from "../storage";

const ALARM_PREFIX = "tabstasis-idle-";
let cachedSettings: Settings = DEFAULT_SETTINGS;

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

  // 1. Handle active tab exemption rules
  if (tab.active) {
    if (cachedSettings.exemptActiveOnlyFocused) {
      // If we don't have the last focused window ID, fetch it (fallback)
      const focusedId = lastFocusedWindowId ?? (await chrome.windows.getLastFocused()).id;
      return tab.windowId === focusedId;
    }
    return true;
  }

  // 2. Audible check
  if (tab.audible && cachedSettings.exemptAudible) {
    return true;
  }

  // 3. Pinned check
  if (tab.pinned && cachedSettings.exemptPinned) {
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
async function updateTabAlarm(tab: chrome.tabs.Tab, lastFocusedWindowId?: number) {
  if (tab.id === undefined) return;

  try {
    const exempt = await isTabExempt(tab, lastFocusedWindowId);
    if (exempt || tab.discarded) {
      await chrome.alarms.clear(getAlarmName(tab.id));
    } else {
      await chrome.alarms.create(getAlarmName(tab.id), {
        delayInMinutes: cachedSettings.hibernationTimeout,
      });
    }
  } catch (error) {
    console.error(`Error updating alarm for tab ${tab.id}:`, error);
  }
}

/**
 * Batch update alarms for all tabs, minimizing window API calls.
 */
async function updateAllTabAlarms() {
  try {
    const tabs = await chrome.tabs.query({});
    const lastFocused = await chrome.windows.getLastFocused();
    for (const tab of tabs) {
      await updateTabAlarm(tab, lastFocused.id);
    }
  } catch (error) {
    console.error("Error updating all tab alarms:", error);
  }
}

/**
 * Scan all browser tabs to sync active pinned tabs and schedule alarms for inactive ones.
 */
async function initializeAllTabs() {
  try {
    // Initial settings load
    cachedSettings = await getSettings();

    const tabs = await chrome.tabs.query({});
    const lastFocused = await chrome.windows.getLastFocused();

    for (const tab of tabs) {
      if (tab.id === undefined) continue;

      // Track active pinned tabs
      if (tab.pinned && tab.url) {
        const url = tab.url;
        if (url.startsWith("http://") || url.startsWith("https://")) {
          await saveActivePinnedTab(tab.id, url);

          if (!cachedSettings.pinnedBaselines.includes(url)) {
            cachedSettings.pinnedBaselines.push(url);
            await saveSettings({ pinnedBaselines: cachedSettings.pinnedBaselines });
          }
        }
      }

      await updateTabAlarm(tab, lastFocused.id);
    }
  } catch (error) {
    console.error("Error during Tab Stasis initialization:", error);
  }
}

// Keep cached settings in sync with storage
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.tabstasis_settings) {
    cachedSettings = changes.tabstasis_settings.newValue;
    // When settings change, re-evaluate all alarms (e.g. if timeout changed)
    updateAllTabAlarms();
  }
});

// Window focus changed listener
chrome.windows.onFocusChanged.addListener(updateAllTabAlarms);

// Tab activated listener
chrome.tabs.onActivated.addListener(updateAllTabAlarms);

// Tab updated listener (URL loaded, pinned status change, audible status change)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  try {
    // 1. Handle pinned state detection and baseline registration
    if (changeInfo.pinned !== undefined || changeInfo.url !== undefined) {
      if (tab.pinned && tab.url) {
        const url = tab.url;
        if (url.startsWith("http://") || url.startsWith("https://")) {
          await saveActivePinnedTab(tabId, url);

          if (!cachedSettings.pinnedBaselines.includes(url)) {
            cachedSettings.pinnedBaselines.push(url);
            await saveSettings({ pinnedBaselines: cachedSettings.pinnedBaselines });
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
      changeInfo.pinned !== undefined
    ) {
      await updateTabAlarm(tab);
    }
  } catch (error) {
    console.error("Error in onUpdated listener:", error);
  }
});

// Tab removed listener
chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  try {
    // Clean up alarm for the closed tab
    await chrome.alarms.clear(getAlarmName(tabId));

    // Check if the tab was registered as active pinned
    const activePinned = await getActivePinnedTabs();
    const baselineUrl = activePinned[tabId.toString()];

    if (baselineUrl) {
      await removeActivePinnedTab(tabId);

      // Prevent recreation if the parent window itself is closing
      if (!removeInfo.isWindowClosing) {
        chrome.tabs.create(
          {
            url: baselineUrl,
            pinned: true,
            active: false,
            windowId: removeInfo.windowId,
          },
          async (newTab) => {
            if (newTab && newTab.id) {
              // Track the newly created tab as pinned
              await saveActivePinnedTab(newTab.id, baselineUrl);

              // Try to immediately discard to keep background footprint zero
              try {
                await chrome.tabs.discard(newTab.id);
              } catch {
                // Discarding immediately can fail if page hasn't initialized yet.
              }
            }
          },
        );
      }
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

// Run sync check on startup
initializeAllTabs();
