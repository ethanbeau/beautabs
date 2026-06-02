import {
  getActivePinnedTabs,
  saveActivePinnedTab,
  removeActivePinnedTab,
  type Settings,
} from "../../storage";

/**
 * Handle move event for pinned tabs.
 */
export async function handlePinnedTabMove(tabId: number, toIndex: number, settings: Settings) {
  if (!settings.persistPinnedTabs) return;
  try {
    const activePinned = await getActivePinnedTabs();
    const entry = activePinned[tabId.toString()];
    if (entry) {
      await saveActivePinnedTab(tabId, entry.url, toIndex);
    }
  } catch (err) {
    console.error("Error updating pinned tab index on move:", err);
  }
}

/**
 * Handle replace event for pinned tabs.
 */
export async function handlePinnedTabReplace(
  addedTabId: number,
  removedTabId: number,
  settings: Settings,
) {
  if (settings.persistPinnedTabs) {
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
}
