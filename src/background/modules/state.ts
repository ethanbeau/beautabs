import {
  getSessionTabStateCache,
  saveSessionTabStateCache,
  getSessionWindowTabsMap,
  saveSessionWindowTabsMap,
  getSessionPendingRecreation,
  saveSessionPendingRecreation,
  DEFAULT_SETTINGS,
  type TabState,
  type Settings,
} from "../../storage";

// Service worker state (backed by session storage)
export const pendingRecreationDiscards = new Map<number, string>();
export const windowTabsMap = new Map<number, Set<number>>();
export const tabStateCache = new Map<number, TabState>();

export let isInitialized = false;
export let isBrowserStartup = true;
export let lastFocusedWindowId: number | undefined;

export function setInitialized(val: boolean) {
  isInitialized = val;
}

export function setBrowserStartup(val: boolean) {
  isBrowserStartup = val;
}

export function setLastFocusedWindowId(id: number | undefined) {
  lastFocusedWindowId = id;
}

/**
 * Persist critical state to session storage to survive service worker suspension.
 */
async function persistState() {
  const windowTabsObj: Record<string, number[]> = {};
  for (const [winId, tabIds] of windowTabsMap.entries()) {
    windowTabsObj[winId.toString()] = Array.from(tabIds);
  }

  const tabStateObj: Record<string, TabState> = {};
  for (const [tabId, state] of tabStateCache.entries()) {
    tabStateObj[tabId.toString()] = state;
  }

  const pendingObj: Record<string, string> = {};
  for (const [tabId, url] of pendingRecreationDiscards.entries()) {
    pendingObj[tabId.toString()] = url;
  }

  await Promise.all([
    saveSessionWindowTabsMap(windowTabsObj),
    saveSessionTabStateCache(tabStateObj),
    saveSessionPendingRecreation(pendingObj),
  ]);
}

/**
 * Restore critical state from session storage.
 */
export async function restoreState() {
  const [windowTabsObj, tabStateObj, pendingObj] = await Promise.all([
    getSessionWindowTabsMap(),
    getSessionTabStateCache(),
    getSessionPendingRecreation(),
  ]);

  windowTabsMap.clear();
  for (const [winId, tabIds] of Object.entries(windowTabsObj)) {
    windowTabsMap.set(parseInt(winId, 10), new Set(tabIds));
  }

  tabStateCache.clear();
  for (const [tabId, state] of Object.entries(tabStateObj)) {
    tabStateCache.set(parseInt(tabId, 10), state);
  }

  pendingRecreationDiscards.clear();
  for (const [tabId, url] of Object.entries(pendingObj)) {
    pendingRecreationDiscards.set(parseInt(tabId, 10), url);
  }
}

let persistStateTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Debounced persistence to session storage.
 *
 * MV3 service workers can be suspended at any time. Keeping the delay short
 * (100 ms instead of 500 ms) minimises the window where an in-flight state
 * change would be lost if the browser suspends the worker before the timer
 * fires. Critical destructive operations (onRemoved) should call
 * persistState() directly for extra safety.
 */
export function debouncedPersistState() {
  if (persistStateTimer) clearTimeout(persistStateTimer);
  persistStateTimer = setTimeout(() => {
    persistState().catch((err) => console.error("Failed to persist state:", err));
    persistStateTimer = null;
  }, 100);
}

export let cachedSettings: Settings = DEFAULT_SETTINGS;

export function setCachedSettings(settings: Settings) {
  cachedSettings = settings;
}
