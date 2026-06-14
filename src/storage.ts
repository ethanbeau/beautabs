export interface Settings {
  hibernationTimeout: number; // in minutes
  exceptionsList: string[]; // list of domains that should not hibernate
  exemptAudible: boolean; // whether tabs playing audio are exempt
  exemptActiveOnlyFocused: boolean; // if true, only active tab of focused window is exempt
  hibernateRegularTabs: boolean; // whether non-pinned tabs are subject to hibernation timeout
  hibernatePinnedTabs: boolean; // whether pinned tabs are subject to hibernation timeout
  persistPinnedTabs: boolean; // whether closed pinned tabs are recreated to persist across sessions
  sidebarRootFolderId: string; // the root folder ID for the Bookmarks Sidebar
  enableSidebar: boolean; // whether the Bookmarks Sidebar feature is enabled
  themeAccent: string; // primary accent color (hex)
  themeBgLight: string; // light mode background color (hex)
  themeBgDark: string; // dark mode background color (hex)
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
  exemptActiveOnlyFocused: false,
  hibernateRegularTabs: true,
  hibernatePinnedTabs: true,
  persistPinnedTabs: true,
  sidebarRootFolderId: "0",
  enableSidebar: true,
  themeAccent: "#f59f00",
  themeBgLight: "#f7f7f7",
  themeBgDark: "#121212",
  sidebarSearchAutoFocus: true,
  sidebarShowFavicons: true,
  themeMode: "system",
  themeFontSize: "medium",
  themeFontFamily: "Outfit",
  customFontFamily: "",
  customFontUrl: "",
  newTabMode: "minimalist",
  newTabAutoFocusSearch: false,
  newTabEnabled: true,
  newTabCustomBackground: null,
  use24HourClock: false,
  showSeconds: false,
  newTabBottomGradient: true,
};

const STORAGE_KEYS = {
  SETTINGS: "beautabs_settings",
  ACTIVE_PINNED_TABS: "beautabs_active_pinned_tabs",
  FOLDER_CUSTOMIZATIONS: "beautabs_folder_customizations",
} as const;

const SESSION_KEYS = {
  WINDOW_TABS_MAP: "beautabs_window_tabs_map",
  TAB_STATE_CACHE: "beautabs_tab_state_cache",
  PENDING_RECREATION: "beautabs_pending_recreation",
  INITIALIZED: "beautabs_session_initialized",
} as const;

// Cache variables to minimize storage I/O
let cachedSettings: Settings | null = null;
let cachedPinnedTabs: Record<string, PinnedTabEntry> | null = null;
let cachedFolderCustomizations: Record<string, FolderCustomization> | null = null;

// Safe access to chrome storage when available
function getLocalStorage(): chrome.storage.LocalStorageArea | null {
  return typeof chrome !== "undefined" && chrome.storage?.local ? chrome.storage.local : null;
}

function getSessionStorage(): chrome.storage.SessionStorageArea | null {
  return typeof chrome !== "undefined" && chrome.storage?.session ? chrome.storage.session : null;
}

// Simple task queue to prevent storage race conditions
class TaskQueue {
  private queue: Promise<void> = Promise.resolve();

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task);
    this.queue = result.then(() => {}).catch(() => {});
    return result;
  }
}

const storageQueue = new TaskQueue();
const sessionQueue = new TaskQueue();

/**
 * Internal unqueued version of getSettings
 */
async function _getSettings(): Promise<Settings> {
  if (cachedSettings) return cachedSettings;

  const store = getLocalStorage();
  if (!store) return DEFAULT_SETTINGS;

  const result = await store.get(STORAGE_KEYS.SETTINGS);
  const saved = result[STORAGE_KEYS.SETTINGS] || {};

  const merged: Settings = { ...DEFAULT_SETTINGS, ...saved };

  // Migration logic (removed exemptPinned from Settings type, handling legacy data)
  if (saved.exemptPinned !== undefined && saved.hibernatePinnedTabs === undefined) {
    merged.hibernatePinnedTabs = !saved.exemptPinned;
  }

  cachedSettings = merged;
  return merged;
}

/**
 * Retrieve the current configuration settings.
 */
export async function getSettings(): Promise<Settings> {
  return storageQueue.enqueue(_getSettings);
}

/**
 * Save configuration settings.
 */
export async function saveSettings(settings: Partial<Settings>): Promise<void> {
  await storageQueue.enqueue(async () => {
    const store = getLocalStorage();
    if (!store) return;

    const current = await _getSettings();
    const updated: Settings = { ...current, ...settings };

    // Cleanup deprecated legacy field if it exists in storage
    if ("exemptPinned" in (updated as any)) {
      delete (updated as any).exemptPinned;
    }

    await store.set({ [STORAGE_KEYS.SETTINGS]: updated });
    cachedSettings = updated;
  });
}

export interface PinnedTabEntry {
  url: string;
  index: number;
}

function normalizePinnedEntry(value: unknown): PinnedTabEntry {
  return typeof value === "string" ? { url: value, index: 0 } : (value as PinnedTabEntry);
}

/**
 * Internal unqueued version of getActivePinnedTabs
 */
async function _getActivePinnedTabs(): Promise<Record<string, PinnedTabEntry>> {
  if (cachedPinnedTabs) return { ...cachedPinnedTabs };

  const store = getLocalStorage();
  if (!store) return {};

  const result = await store.get(STORAGE_KEYS.ACTIVE_PINNED_TABS);
  const raw = result[STORAGE_KEYS.ACTIVE_PINNED_TABS] || {};
  const entries: Record<string, PinnedTabEntry> = {};

  for (const [key, value] of Object.entries(raw)) {
    entries[key] = normalizePinnedEntry(value);
  }

  cachedPinnedTabs = entries;
  return { ...entries };
}

/**
 * Retrieve active pinned tab mappings (tabId as string -> PinnedTabEntry).
 */
export async function getActivePinnedTabs(): Promise<Record<string, PinnedTabEntry>> {
  return storageQueue.enqueue(_getActivePinnedTabs);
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

    const mappings = await _getActivePinnedTabs();
    mappings[tabId.toString()] = { url, index };

    await store.set({ [STORAGE_KEYS.ACTIVE_PINNED_TABS]: mappings });
    cachedPinnedTabs = mappings;
  });
}

/**
 * Replace the full active pinned tabs mapping.
 */
export async function replaceActivePinnedTabs(
  mappings: Record<string, PinnedTabEntry>,
): Promise<void> {
  await storageQueue.enqueue(async () => {
    const store = getLocalStorage();
    if (!store) return;

    const nextMappings = { ...mappings };
    await store.set({ [STORAGE_KEYS.ACTIVE_PINNED_TABS]: nextMappings });
    cachedPinnedTabs = nextMappings;
  });
}

/**
 * Remove an active pinned tab from mapping.
 */
export async function removeActivePinnedTab(tabId: number): Promise<void> {
  await storageQueue.enqueue(async () => {
    const store = getLocalStorage();
    if (!store) return;

    const mappings = await _getActivePinnedTabs();
    delete mappings[tabId.toString()];

    await store.set({ [STORAGE_KEYS.ACTIVE_PINNED_TABS]: mappings });
    cachedPinnedTabs = mappings;
  });
}

export interface FolderCustomization {
  emoji?: string;
  color?: string;
}

/**
 * Internal unqueued version of getFolderCustomizations
 */
async function _getFolderCustomizations(): Promise<Record<string, FolderCustomization>> {
  if (cachedFolderCustomizations) return { ...cachedFolderCustomizations };

  const store = getLocalStorage();
  if (!store) return {};

  const result = await store.get(STORAGE_KEYS.FOLDER_CUSTOMIZATIONS);
  const customs = result[STORAGE_KEYS.FOLDER_CUSTOMIZATIONS] || {};
  cachedFolderCustomizations = customs;
  return { ...customs };
}

/**
 * Retrieve all folder customization settings.
 */
export async function getFolderCustomizations(): Promise<Record<string, FolderCustomization>> {
  return storageQueue.enqueue(_getFolderCustomizations);
}

/**
 * Save folder customization.
 */
export async function saveFolderCustomization(
  folderId: string,
  customization: FolderCustomization,
): Promise<void> {
  await storageQueue.enqueue(async () => {
    const store = getLocalStorage();
    if (!store) return;

    const current = await _getFolderCustomizations();
    current[folderId] = customization;

    await store.set({ [STORAGE_KEYS.FOLDER_CUSTOMIZATIONS]: current });
    cachedFolderCustomizations = current;
  });
}

/**
 * Remove folder customization.
 */
export async function removeFolderCustomization(folderId: string): Promise<void> {
  await storageQueue.enqueue(async () => {
    const store = getLocalStorage();
    if (!store) return;

    const current = await _getFolderCustomizations();
    delete current[folderId];

    await store.set({ [STORAGE_KEYS.FOLDER_CUSTOMIZATIONS]: current });
    cachedFolderCustomizations = current;
  });
}

// Session Storage Helpers

export interface TabState {
  pinned: boolean;
  discarded: boolean;
  active: boolean;
  windowId: number;
}

export async function getSessionTabStateCache(): Promise<Record<string, TabState>> {
  return sessionQueue.enqueue(async () => {
    const store = getSessionStorage();
    if (!store) return {};
    const result = await store.get(SESSION_KEYS.TAB_STATE_CACHE);
    return result[SESSION_KEYS.TAB_STATE_CACHE] || {};
  });
}

export async function saveSessionTabStateCache(cache: Record<string, TabState>): Promise<void> {
  await sessionQueue.enqueue(async () => {
    const store = getSessionStorage();
    if (!store) return;
    await store.set({ [SESSION_KEYS.TAB_STATE_CACHE]: cache });
  });
}

export async function getSessionWindowTabsMap(): Promise<Record<string, number[]>> {
  return sessionQueue.enqueue(async () => {
    const store = getSessionStorage();
    if (!store) return {};
    const result = await store.get(SESSION_KEYS.WINDOW_TABS_MAP);
    return result[SESSION_KEYS.WINDOW_TABS_MAP] || {};
  });
}

export async function saveSessionWindowTabsMap(map: Record<string, number[]>): Promise<void> {
  await sessionQueue.enqueue(async () => {
    const store = getSessionStorage();
    if (!store) return;
    await store.set({ [SESSION_KEYS.WINDOW_TABS_MAP]: map });
  });
}

export async function getSessionPendingRecreation(): Promise<Record<string, string>> {
  return sessionQueue.enqueue(async () => {
    const store = getSessionStorage();
    if (!store) return {};
    const result = await store.get(SESSION_KEYS.PENDING_RECREATION);
    return result[SESSION_KEYS.PENDING_RECREATION] || {};
  });
}

export async function saveSessionPendingRecreation(pending: Record<string, string>): Promise<void> {
  await sessionQueue.enqueue(async () => {
    const store = getSessionStorage();
    if (!store) return;
    await store.set({ [SESSION_KEYS.PENDING_RECREATION]: pending });
  });
}

export async function getSessionInitialized(): Promise<boolean> {
  return sessionQueue.enqueue(async () => {
    const store = getSessionStorage();
    if (!store) return false;
    const result = await store.get(SESSION_KEYS.INITIALIZED);
    return Boolean(result[SESSION_KEYS.INITIALIZED]);
  });
}

export async function setSessionInitialized(val: boolean): Promise<void> {
  await sessionQueue.enqueue(async () => {
    const store = getSessionStorage();
    if (!store) return;
    await store.set({ [SESSION_KEYS.INITIALIZED]: val });
  });
}

/**
 * Invalidate all in-memory caches (useful if external changes are detected).
 */
export function invalidateCache(): void {
  cachedSettings = null;
  cachedPinnedTabs = null;
  cachedFolderCustomizations = null;
}

// Synchronize in-memory caches across extension contexts (service worker,
// options page, sidepanel, newtab) whenever chrome.storage.local changes.
// Without this, a write in one context leaves every other context's cache
// stale until it restarts or explicitly calls invalidateCache().
if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    if (changes[STORAGE_KEYS.SETTINGS]) {
      cachedSettings = changes[STORAGE_KEYS.SETTINGS].newValue ?? null;
    }
    if (changes[STORAGE_KEYS.ACTIVE_PINNED_TABS]) {
      const raw = changes[STORAGE_KEYS.ACTIVE_PINNED_TABS].newValue;
      if (raw == null) {
        cachedPinnedTabs = null;
      } else {
        const entries: Record<string, PinnedTabEntry> = {};
        for (const [key, value] of Object.entries(raw)) {
          entries[key] = normalizePinnedEntry(value);
        }
        cachedPinnedTabs = entries;
      }
    }
    if (changes[STORAGE_KEYS.FOLDER_CUSTOMIZATIONS]) {
      cachedFolderCustomizations = changes[STORAGE_KEYS.FOLDER_CUSTOMIZATIONS].newValue ?? null;
    }
  });
}
