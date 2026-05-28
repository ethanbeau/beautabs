import {
  getSettings,
  saveSettings,
  getActivePinnedTabs,
  saveActivePinnedTab,
  removeActivePinnedTab,
} from "../storage";

const ALARM_PREFIX = "tabstasis-idle-";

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
 * Scan all browser tabs to sync active pinned tabs and schedule alarms for inactive ones.
 */
async function initializeAllTabs() {
  try {
    const tabs = await chrome.tabs.query({});
    const settings = await getSettings();

    for (const tab of tabs) {
      if (tab.id === undefined) continue;

      // Track active pinned tabs
      if (tab.pinned && tab.url) {
        const url = tab.url;
        if (url.startsWith("http://") || url.startsWith("https://")) {
          await saveActivePinnedTab(tab.id, url);

          if (!settings.pinnedBaselines.includes(url)) {
            settings.pinnedBaselines.push(url);
            await saveSettings({ pinnedBaselines: settings.pinnedBaselines });
          }
        }
      }

      // Schedule alarms for inactive, non-audible, non-discarded tabs
      if (!tab.active && !tab.audible && !tab.discarded) {
        await chrome.alarms.create(getAlarmName(tab.id), {
          delayInMinutes: settings.hibernationTimeout,
        });
      } else {
        await chrome.alarms.clear(getAlarmName(tab.id));
      }
    }
  } catch (error) {
    console.error("Error during Tab Stasis initialization:", error);
  }
}

// Tab activated listener
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    // Clear the alarm for the newly activated tab
    await chrome.alarms.clear(getAlarmName(activeInfo.tabId));

    // Find all other tabs in this window and ensure they have alarms
    const windowTabs = await chrome.tabs.query({ windowId: activeInfo.windowId });
    const settings = await getSettings();

    for (const tab of windowTabs) {
      if (tab.id === undefined) continue;

      if (tab.id !== activeInfo.tabId) {
        if (!tab.active && !tab.audible && !tab.discarded) {
          await chrome.alarms.create(getAlarmName(tab.id), {
            delayInMinutes: settings.hibernationTimeout,
          });
        }
      }
    }
  } catch (error) {
    console.error("Error in onActivated listener:", error);
  }
});

// Tab updated listener (URL loaded, pinned status change, audible status change)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  try {
    // 1. Handle pinned state detection and baseline registration
    if (changeInfo.pinned !== undefined || changeInfo.url !== undefined) {
      if (tab.pinned && tab.url) {
        const url = tab.url;
        if (url.startsWith("http://") || url.startsWith("https://")) {
          await saveActivePinnedTab(tabId, url);

          const settings = await getSettings();
          if (!settings.pinnedBaselines.includes(url)) {
            settings.pinnedBaselines.push(url);
            await saveSettings({ pinnedBaselines: settings.pinnedBaselines });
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
      if (tab.active || tab.audible || tab.discarded) {
        await chrome.alarms.clear(getAlarmName(tabId));
      } else {
        const settings = await getSettings();
        await chrome.alarms.create(getAlarmName(tabId), {
          delayInMinutes: settings.hibernationTimeout,
        });
      }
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
                // That is fine, the inactivity alarm will trigger soon.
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
    if (!tab.active && !tab.audible && !tab.discarded) {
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
