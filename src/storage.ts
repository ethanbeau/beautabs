export interface Settings {
  hibernationTimeout: number; // in minutes
  pinnedBaselines: string[]; // list of pinned baseline URLs
  exceptionsList: string[]; // list of domains that should not hibernate
  exemptAudible: boolean; // whether tabs playing audio are exempt
  exemptPinned: boolean; // whether pinned tabs are exempt from hibernation
  exemptActiveOnlyFocused: boolean; // if true, only active tab of focused window is exempt
}

export const DEFAULT_SETTINGS: Settings = {
  hibernationTimeout: 30,
  pinnedBaselines: [],
  exceptionsList: [],
  exemptAudible: true,
  exemptPinned: false,
  exemptActiveOnlyFocused: false,
};

const STORAGE_KEYS = {
  SETTINGS: "tabstasis_settings",
  ACTIVE_PINNED_TABS: "tabstasis_active_pinned_tabs",
};

// Safe access to chrome storage when available
function getStorage(): chrome.storage.LocalStorageArea | null {
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
    return chrome.storage.local;
  }
  return null;
}

/**
 * Retrieve the current configuration settings.
 */
export async function getSettings(): Promise<Settings> {
  const store = getStorage();
  if (!store) {
    return DEFAULT_SETTINGS;
  }

  return new Promise((resolve) => {
    store.get(STORAGE_KEYS.SETTINGS, (result) => {
      const saved = result[STORAGE_KEYS.SETTINGS];
      if (saved) {
        resolve({
          hibernationTimeout:
            typeof saved.hibernationTimeout === "number"
              ? saved.hibernationTimeout
              : DEFAULT_SETTINGS.hibernationTimeout,
          pinnedBaselines: Array.isArray(saved.pinnedBaselines)
            ? saved.pinnedBaselines
            : DEFAULT_SETTINGS.pinnedBaselines,
          exceptionsList: Array.isArray(saved.exceptionsList)
            ? saved.exceptionsList
            : DEFAULT_SETTINGS.exceptionsList,
          exemptAudible:
            typeof saved.exemptAudible === "boolean"
              ? saved.exemptAudible
              : DEFAULT_SETTINGS.exemptAudible,
          exemptPinned:
            typeof saved.exemptPinned === "boolean"
              ? saved.exemptPinned
              : DEFAULT_SETTINGS.exemptPinned,
          exemptActiveOnlyFocused:
            typeof saved.exemptActiveOnlyFocused === "boolean"
              ? saved.exemptActiveOnlyFocused
              : DEFAULT_SETTINGS.exemptActiveOnlyFocused,
        });
      } else {
        resolve(DEFAULT_SETTINGS);
      }
    });
  });
}

/**
 * Save configuration settings.
 */
export async function saveSettings(settings: Partial<Settings>): Promise<void> {
  const store = getStorage();
  if (!store) return;

  const current = await getSettings();
  const updated: Settings = {
    hibernationTimeout:
      typeof settings.hibernationTimeout === "number"
        ? settings.hibernationTimeout
        : current.hibernationTimeout,
    pinnedBaselines: Array.isArray(settings.pinnedBaselines)
      ? settings.pinnedBaselines
      : current.pinnedBaselines,
    exceptionsList: Array.isArray(settings.exceptionsList)
      ? settings.exceptionsList
      : current.exceptionsList,
    exemptAudible:
      typeof settings.exemptAudible === "boolean" ? settings.exemptAudible : current.exemptAudible,
    exemptPinned:
      typeof settings.exemptPinned === "boolean" ? settings.exemptPinned : current.exemptPinned,
    exemptActiveOnlyFocused:
      typeof settings.exemptActiveOnlyFocused === "boolean"
        ? settings.exemptActiveOnlyFocused
        : current.exemptActiveOnlyFocused,
  };

  return new Promise((resolve) => {
    store.set({ [STORAGE_KEYS.SETTINGS]: updated }, () => {
      resolve();
    });
  });
}

/**
 * Retrieve active pinned tab mappings (tabId as string -> baseline URL).
 */
export async function getActivePinnedTabs(): Promise<Record<string, string>> {
  const store = getStorage();
  if (!store) {
    return {};
  }

  return new Promise((resolve) => {
    store.get(STORAGE_KEYS.ACTIVE_PINNED_TABS, (result) => {
      resolve(result[STORAGE_KEYS.ACTIVE_PINNED_TABS] || {});
    });
  });
}

/**
 * Update active pinned tabs mapping.
 */
export async function saveActivePinnedTab(tabId: number, baselineUrl: string): Promise<void> {
  const store = getStorage();
  if (!store) return;

  const mappings = await getActivePinnedTabs();
  mappings[tabId.toString()] = baselineUrl;

  return new Promise((resolve) => {
    store.set({ [STORAGE_KEYS.ACTIVE_PINNED_TABS]: mappings }, () => {
      resolve();
    });
  });
}

/**
 * Remove an active pinned tab from mapping.
 */
export async function removeActivePinnedTab(tabId: number): Promise<void> {
  const store = getStorage();
  if (!store) return;

  const mappings = await getActivePinnedTabs();
  delete mappings[tabId.toString()];

  return new Promise((resolve) => {
    store.set({ [STORAGE_KEYS.ACTIVE_PINNED_TABS]: mappings }, () => {
      resolve();
    });
  });
}

/**
 * Clear all active pinned tab mappings.
 */
export async function clearActivePinnedTabs(): Promise<void> {
  const store = getStorage();
  if (!store) return;

  return new Promise((resolve) => {
    store.remove(STORAGE_KEYS.ACTIVE_PINNED_TABS, () => {
      resolve();
    });
  });
}
