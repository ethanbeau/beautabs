import { type Settings, DEFAULT_SETTINGS } from "../../storage";
import { getAlarmName } from "./utils";
import { isHostExempt } from "../../utils";
import { lastFocusedWindowId } from "./state";

let cachedSettings: Settings = DEFAULT_SETTINGS;

export function setCachedSettings(settings: Settings) {
  cachedSettings = settings;
}

/**
 * Determine if a tab is exempt from hibernation based on user configurations.
 */
export async function isTabExempt(
  tab: chrome.tabs.Tab,
  windowIdOverride?: number,
): Promise<boolean> {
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
        const focusedId =
          windowIdOverride ?? lastFocusedWindowId ?? (await chrome.windows.getLastFocused()).id;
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
export async function updateTabAlarm(
  tab: chrome.tabs.Tab,
  lastFocusedWindowIdOverride?: number,
  force = false,
) {
  if (tab.id === undefined) return;

  try {
    const exempt = await isTabExempt(tab, lastFocusedWindowIdOverride);
    const alarmName = getAlarmName(tab.id);
    if (exempt || tab.discarded) {
      await chrome.alarms.clear(alarmName);
    } else {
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
 * Update alarms for specific tabs by their IDs.
 */
export async function updateTabAlarmsByIds(tabIds: number[], force = false) {
  try {
    const focusedId = lastFocusedWindowId;
    await Promise.all(
      tabIds.map(async (id) => {
        try {
          const tab = await chrome.tabs.get(id);
          await updateTabAlarm(tab, focusedId, force);
        } catch {
          // Tab might have been closed
        }
      }),
    );
  } catch (error) {
    console.error("Error updating selective tab alarms:", error);
  }
}

let updateAlarmsTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Batch update alarms for all tabs, minimizing window API calls.
 */
export async function updateAllTabAlarms(force = false) {
  // If we only care about the focused window's active tab, and focus hasn't changed,
  // we might be able to skip a full scan. But for simplicity and correctness when
  // settings change, we keep the full scan option but allow selective triggers.

  if (updateAlarmsTimer) {
    clearTimeout(updateAlarmsTimer);
    updateAlarmsTimer = null;
  }

  const performUpdate = async () => {
    try {
      const tabs = await chrome.tabs.query({});
      const focusedId = lastFocusedWindowId;

      // Update all alarms in parallel
      await Promise.all(tabs.map((tab) => updateTabAlarm(tab, focusedId, force)));
    } catch (error) {
      console.error("Error updating all tab alarms:", error);
    } finally {
      updateAlarmsTimer = null;
    }
  };

  if (force) {
    await performUpdate();
  } else {
    updateAlarmsTimer = setTimeout(performUpdate, 150);
  }
}
