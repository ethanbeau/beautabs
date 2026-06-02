export interface Settings {
  hibernationTimeout: number; // in minutes
  exceptionsList: string[]; // list of domains that should not hibernate
  exemptAudible: boolean; // whether tabs playing audio are exempt
  exemptPinned: boolean; // DEPRECATED: superseded by hibernatePinnedTabs
  exemptActiveOnlyFocused: boolean; // if true, only active tab of focused window is exempt
  hibernateRegularTabs: boolean; // whether non-pinned tabs are subject to hibernation timeout
  hibernatePinnedTabs: boolean; // whether pinned tabs are subject to hibernation timeout
  persistPinnedTabs: boolean; // whether closed pinned tabs are recreated to persist across sessions
  sidebarRootFolderId: string; // the root folder ID for the Bookmarks Sidebar
  enableSidebar: boolean; // whether the Bookmarks Sidebar feature is enabled
  themeAccent: string; // primary accent color (hex)
  themeBgLight: string; // light mode background color (hex)
  themeBgDark: string; // dark mode background color (hex)
  hibernateOnlyOnBattery: boolean; // suspend hibernation when plugged in
  sidebarSearchAutoFocus: boolean; // auto-focus search bar when sidebar opens
  sidebarShowFavicons: boolean; // show favicons in the sidebar bookmark items
  themeMode: "system" | "light" | "dark"; // theme color preference
  themeFontSize: "small" | "medium" | "large"; // theme font size preference
  themeFontFamily: string; // theme font family preference
  customFontFamily: string; // custom font family name
  customFontUrl: string; // custom google fonts css url
  newTabMode: "dashboard" | "minimalist"; // presentation style for the new tab page override
  newTabAutoFocusSearch: boolean; // auto-focus the search bar when the new tab page opens
  newTabEnabled: boolean; // whether the New Tab Page override is active
  newTabCustomBackground: string | null; // base64 encoded background image or null
  use24HourClock: boolean; // whether to use 24-hour format
  showSeconds: boolean; // whether to show seconds on the clock
  newTabBottomGradient: boolean; // whether to show a primary color gradient from the bottom
}

export const DEFAULT_SETTINGS: Settings = {
  hibernationTimeout: 30,
  exceptionsList: [],
  exemptAudible: true,
  exemptPinned: false,
  exemptActiveOnlyFocused: false,
  hibernateRegularTabs: true,
  hibernatePinnedTabs: true,
  persistPinnedTabs: true,
  sidebarRootFolderId: "0",
  enableSidebar: true,
  themeAccent: "#f59f00",
  themeBgLight: "#f7f7f7",
  themeBgDark: "#121212",
  hibernateOnlyOnBattery: false,
  sidebarSearchAutoFocus: true,
  sidebarShowFavicons: true,
  themeMode: "system",
  themeFontSize: "medium",
  themeFontFamily: "Outfit",
  customFontFamily: "",
  customFontUrl: "",
  newTabMode: "dashboard",
  newTabAutoFocusSearch: false,
  newTabEnabled: true,
  newTabCustomBackground: null,
  use24HourClock: false,
  showSeconds: false,
  newTabBottomGradient: false,
};

const STORAGE_KEYS = {
  SETTINGS: "tabstasis_settings",
  ACTIVE_PINNED_TABS: "tabstasis_active_pinned_tabs",
  FOLDER_CUSTOMIZATIONS: "tabstasis_folder_customizations",
} as const;

const SESSION_KEYS = {
  WINDOW_TABS_MAP: "tabstasis_window_tabs_map",
  TAB_STATE_CACHE: "tabstasis_tab_state_cache",
  PENDING_RECREATION: "tabstasis_pending_recreation",
} as const;

// Safe access to chrome storage when available
function getLocalStorage(): chrome.storage.LocalStorageArea | null {
  return typeof chrome !== "undefined" && chrome.storage?.local ? chrome.storage.local : null;
}

function getSessionStorage(): chrome.storage.SessionStorageArea | null {
  return typeof chrome !== "undefined" && chrome.storage?.session ? chrome.storage.session : null;
}

// Simple task queue to prevent storage race conditions
class TaskQueue {
  private queue: Promise<any> = Promise.resolve();

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.catch(() => {});
    return result;
  }
}

const storageQueue = new TaskQueue();

/**
 * Retrieve the current configuration settings.
 */
export async function getSettings(): Promise<Settings> {
  const store = getLocalStorage();
  if (!store) return DEFAULT_SETTINGS;

  const result = await store.get(STORAGE_KEYS.SETTINGS);
  const saved = result[STORAGE_KEYS.SETTINGS] || {};
  const merged: Settings = { ...DEFAULT_SETTINGS, ...saved };
  // Migrate deprecated exemptPinned -> hibernatePinnedTabs
  if (saved.exemptPinned !== undefined && saved.hibernatePinnedTabs === undefined) {
    merged.hibernatePinnedTabs = !saved.exemptPinned;
  }
  return merged;
}

/**
 * Save configuration settings.
 */
export async function saveSettings(settings: Partial<Settings>): Promise<void> {
  await storageQueue.enqueue(async () => {
    const store = getLocalStorage();
    if (!store) return;

    const current = await getSettings();
    const updated: Settings = { ...current, ...settings };

    await store.set({ [STORAGE_KEYS.SETTINGS]: updated });
  });
}

export interface PinnedTabEntry {
  url: string;
  index: number;
}

/**
 * Retrieve active pinned tab mappings (tabId as string -> PinnedTabEntry).
 */
export async function getActivePinnedTabs(): Promise<Record<string, PinnedTabEntry>> {
  const store = getLocalStorage();
  if (!store) return {};

  const result = await store.get(STORAGE_KEYS.ACTIVE_PINNED_TABS);
  const raw = result[STORAGE_KEYS.ACTIVE_PINNED_TABS] || {};
  const entries: Record<string, PinnedTabEntry> = {};
  for (const [key, value] of Object.entries(raw)) {
    // Migrate old string format (url only) to new { url, index } format
    entries[key] = typeof value === "string" ? { url: value, index: 0 } : (value as PinnedTabEntry);
  }
  return entries;
}

/**
 * Update active pinned tabs mapping.
 */
export async function saveActivePinnedTab(
  tabId: number,
  url: string,
  index: number,
): Promise<void> {
  await storageQueue.enqueue(async () => {
    const store = getLocalStorage();
    if (!store) return;

    const mappings = await getActivePinnedTabs();
    mappings[tabId.toString()] = { url, index };

    await store.set({ [STORAGE_KEYS.ACTIVE_PINNED_TABS]: mappings });
  });
}

/**
 * Remove an active pinned tab from mapping.
 */
export async function removeActivePinnedTab(tabId: number): Promise<void> {
  await storageQueue.enqueue(async () => {
    const store = getLocalStorage();
    if (!store) return;

    const mappings = await getActivePinnedTabs();
    delete mappings[tabId.toString()];

    await store.set({ [STORAGE_KEYS.ACTIVE_PINNED_TABS]: mappings });
  });
}

/**
 * Clear all active pinned tab mappings.
 */
export async function clearActivePinnedTabs(): Promise<void> {
  await storageQueue.enqueue(async () => {
    const store = getLocalStorage();
    if (!store) return;

    await store.remove(STORAGE_KEYS.ACTIVE_PINNED_TABS);
  });
}

export interface FolderCustomization {
  emoji?: string;
  color?: string;
}

/**
 * Retrieve all folder customization settings.
 */
export async function getFolderCustomizations(): Promise<Record<string, FolderCustomization>> {
  const store = getLocalStorage();
  if (!store) return {};

  const result = await store.get(STORAGE_KEYS.FOLDER_CUSTOMIZATIONS);
  return result[STORAGE_KEYS.FOLDER_CUSTOMIZATIONS] || {};
}

/**
 * Save folder customization.
 */
export async function saveFolderCustomization(
  folderId: string,
  customization: FolderCustomization,
): Promise<void> {
  const store = getLocalStorage();
  if (!store) return;

  const current = await getFolderCustomizations();
  current[folderId] = customization;

  await store.set({ [STORAGE_KEYS.FOLDER_CUSTOMIZATIONS]: current });
}

/**
 * Remove folder customization.
 */
export async function removeFolderCustomization(folderId: string): Promise<void> {
  const store = getLocalStorage();
  if (!store) return;

  const current = await getFolderCustomizations();
  delete current[folderId];

  await store.set({ [STORAGE_KEYS.FOLDER_CUSTOMIZATIONS]: current });
}

// Session Storage Helpers

export interface TabState {
  pinned: boolean;
  discarded: boolean;
  windowId: number;
}

export async function getSessionTabStateCache(): Promise<Record<string, TabState>> {
  const store = getSessionStorage();
  if (!store) return {};
  const result = await store.get(SESSION_KEYS.TAB_STATE_CACHE);
  return result[SESSION_KEYS.TAB_STATE_CACHE] || {};
}

export async function saveSessionTabStateCache(cache: Record<string, TabState>): Promise<void> {
  const store = getSessionStorage();
  if (!store) return;
  await store.set({ [SESSION_KEYS.TAB_STATE_CACHE]: cache });
}

export async function getSessionWindowTabsMap(): Promise<Record<string, number[]>> {
  const store = getSessionStorage();
  if (!store) return {};
  const result = await store.get(SESSION_KEYS.WINDOW_TABS_MAP);
  return result[SESSION_KEYS.WINDOW_TABS_MAP] || {};
}

export async function saveSessionWindowTabsMap(map: Record<string, number[]>): Promise<void> {
  const store = getSessionStorage();
  if (!store) return;
  await store.set({ [SESSION_KEYS.WINDOW_TABS_MAP]: map });
}

export async function getSessionPendingRecreation(): Promise<Record<string, string>> {
  const store = getSessionStorage();
  if (!store) return {};
  const result = await store.get(SESSION_KEYS.PENDING_RECREATION);
  return result[SESSION_KEYS.PENDING_RECREATION] || {};
}

export async function saveSessionPendingRecreation(pending: Record<string, string>): Promise<void> {
  const store = getSessionStorage();
  if (!store) return;
  await store.set({ [SESSION_KEYS.PENDING_RECREATION]: pending });
}
