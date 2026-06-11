import { getSettings, saveSettings, DEFAULT_SETTINGS, type Settings } from "../storage";
import { applyTheme } from "../theme";
import { isHostExempt, cn } from "../utils";

// ---------------------------------------------------------------------------
// Schema-driven form binding
// ---------------------------------------------------------------------------
// Each SettingBinding maps a Settings key to a DOM element and describes how
// to read and write its value. Adding a new setting only requires one new
// entry here — loadConfig, saveConfig, and checkIfChanged all loop over these
// bindings automatically.
// ---------------------------------------------------------------------------

type BindingType = "checkbox" | "number" | "value" | "custom";

interface SettingBinding<K extends keyof Settings = keyof Settings> {
  key: K;
  type: BindingType;
  elementId?: string;
  /** Override: read current value from the DOM (for custom fields) */
  get?: () => Settings[K];
  /** Override: set DOM value from stored settings value */
  set?: (val: Settings[K]) => void;
  /** Override: compare stored vs current (default: ===) */
  equal?: (a: Settings[K], b: Settings[K]) => boolean;
}

function inputEl(id: string): HTMLInputElement {
  return document.getElementById(id) as HTMLInputElement;
}
function selectEl(id: string): HTMLSelectElement {
  return document.getElementById(id) as HTMLSelectElement;
}

// ---------------------------------------------------------------------------
// Custom fields that don't map 1:1 to a single element
// ---------------------------------------------------------------------------
const exceptionsInput = document.getElementById("exceptions-input") as HTMLTextAreaElement;

function getExceptionsFromInput(): string[] {
  return exceptionsInput.value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

// ---------------------------------------------------------------------------
// Binding registry
// ---------------------------------------------------------------------------
const SETTING_BINDINGS: SettingBinding[] = [
  { key: "hibernationTimeout", type: "number", elementId: "timeout-input" },
  { key: "exemptAudible", type: "checkbox", elementId: "exempt-audible-input" },
  { key: "exemptActiveOnlyFocused", type: "checkbox", elementId: "exempt-active-focused-input" },
  { key: "hibernateRegularTabs", type: "checkbox", elementId: "hibernate-regular-input" },
  { key: "hibernatePinnedTabs", type: "checkbox", elementId: "hibernate-pinned-input" },
  { key: "persistPinnedTabs", type: "checkbox", elementId: "persist-pinned-input" },
  { key: "enableSidebar", type: "checkbox", elementId: "enable-sidebar-input" },
  { key: "sidebarSearchAutoFocus", type: "checkbox", elementId: "sidebar-search-autofocus-input" },
  { key: "sidebarShowFavicons", type: "checkbox", elementId: "sidebar-show-favicons-input" },
  { key: "newTabEnabled", type: "checkbox", elementId: "new-tab-enabled-input" },
  { key: "newTabAutoFocusSearch", type: "checkbox", elementId: "new-tab-search-autofocus-input" },
  { key: "use24HourClock", type: "checkbox", elementId: "use-24hour-clock-input" },
  { key: "showSeconds", type: "checkbox", elementId: "show-seconds-input" },
  { key: "newTabBottomGradient", type: "checkbox", elementId: "new-tab-bottom-gradient-input" },
  { key: "themeAccent", type: "value", elementId: "theme-accent-input" },
  { key: "themeBgLight", type: "value", elementId: "theme-light-bg-input" },
  { key: "themeBgDark", type: "value", elementId: "theme-dark-bg-input" },
  { key: "themeMode", type: "value", elementId: "theme-mode-select" },
  { key: "themeFontSize", type: "value", elementId: "theme-font-size-select" },
  { key: "themeFontFamily", type: "value", elementId: "theme-font-family-select" },
  { key: "customFontFamily", type: "value", elementId: "custom-font-family-input" },
  { key: "customFontUrl", type: "value", elementId: "custom-font-url-input" },
  { key: "newTabMode", type: "value", elementId: "new-tab-mode-select" },
  // sidebarRootFolderId is managed separately (needs async dropdown population)
  // newTabCustomBackground is managed separately (file upload)
  // exceptionsList is managed separately (multiline textarea → string[])
  {
    key: "sidebarRootFolderId",
    type: "custom",
    get: () => selectEl("sidebar-root-select").value as Settings["sidebarRootFolderId"],
    set: (val) => {
      selectEl("sidebar-root-select").value = val as string;
    },
  },
  {
    key: "exceptionsList",
    type: "custom",
    get: () => getExceptionsFromInput() as Settings["exceptionsList"],
    set: (val) => {
      exceptionsInput.value = (val as string[]).join("\n");
    },
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  },
];

// ---------------------------------------------------------------------------
// Generic helpers that operate on SETTING_BINDINGS
// ---------------------------------------------------------------------------

function getElementValue(binding: SettingBinding): any {
  if (binding.get) return binding.get();
  const el = document.getElementById(binding.elementId!) as HTMLInputElement | HTMLSelectElement;
  if (!el) return undefined;
  if (binding.type === "checkbox") return (el as HTMLInputElement).checked;
  if (binding.type === "number") return parseInt((el as HTMLInputElement).value, 10);
  return (el as HTMLInputElement | HTMLSelectElement).value;
}

function setElementValue(binding: SettingBinding, val: any): void {
  if (binding.set) {
    binding.set(val);
    return;
  }
  const el = document.getElementById(binding.elementId!) as HTMLInputElement | HTMLSelectElement;
  if (!el) return;
  if (binding.type === "checkbox") (el as HTMLInputElement).checked = Boolean(val);
  else (el as HTMLInputElement | HTMLSelectElement).value = val ?? "";
}

function valuesEqual(binding: SettingBinding, a: any, b: any): boolean {
  if (binding.equal) return binding.equal(a, b);
  if (binding.type === "value" && typeof a === "string" && typeof b === "string") {
    return a.toLowerCase() === b.toLowerCase();
  }
  return a === b;
}

// ---------------------------------------------------------------------------
// State — only for fields that can't be driven by a binding
// ---------------------------------------------------------------------------
let originalNewTabCustomBackground: string | null = null;
let currentNewTabCustomBackground: string | null = null;

// ---------------------------------------------------------------------------
// Static DOM references (non-binding UI elements)
// ---------------------------------------------------------------------------
const saveBtn = document.getElementById("save-btn") as HTMLButtonElement;
const restoreBtn = document.getElementById("restore-btn") as HTMLButtonElement;
const statusMessage = document.getElementById("status-message") as HTMLDivElement;

const sidebarRootSection = document.getElementById("sidebar-root-section") as HTMLDivElement;
const testSidebarBtn = document.getElementById("test-sidebar-btn") as HTMLButtonElement;
const minimalistClockSettings = document.getElementById(
  "minimalist-clock-settings",
) as HTMLDivElement;
const customFontSettings = document.getElementById("custom-font-settings") as HTMLDivElement;

const themeAccentInput = inputEl("theme-accent-input");
const themeLightBgInput = inputEl("theme-light-bg-input");
const themeDarkBgInput = inputEl("theme-dark-bg-input");
const themeModeSelect = selectEl("theme-mode-select");
const themeFontSizeSelect = selectEl("theme-font-size-select");
const themeFontFamilySelect = selectEl("theme-font-family-select");
const customFontFamilyInput = inputEl("custom-font-family-input");
const customFontUrlInput = inputEl("custom-font-url-input");
const newTabModeSelect = selectEl("new-tab-mode-select");
const enableSidebarInput = inputEl("enable-sidebar-input");

const accentPresets = document.getElementById("accent-presets") as HTMLDivElement;
const lightBgPresets = document.getElementById("light-bg-presets") as HTMLDivElement;
const darkBgPresets = document.getElementById("dark-bg-presets") as HTMLDivElement;

const statTotalTabs = document.getElementById("stat-total-tabs") as HTMLSpanElement;
const statActiveTabs = document.getElementById("stat-active-tabs") as HTMLSpanElement;
const statHibernatedTabs = document.getElementById("stat-hibernated-tabs") as HTMLSpanElement;
const memorySavedValue = document.getElementById("memory-saved-value") as HTMLSpanElement;
const memorySavedProgress = document.getElementById("memory-saved-progress") as HTMLDivElement;
const memorySavedPercentage = document.getElementById("memory-saved-percentage") as HTMLSpanElement;

const btnHibernateNow = document.getElementById("btn-hibernate-now") as HTMLButtonElement;
const btnWakeAll = document.getElementById("btn-wake-all") as HTMLButtonElement;

const bgUploadBtn = document.getElementById("bg-upload-btn") as HTMLButtonElement;
const bgUploadInput = document.getElementById("bg-upload-input") as HTMLInputElement;
const bgClearBtn = document.getElementById("bg-clear-btn") as HTMLButtonElement;
const bgPreviewContainer = document.getElementById("bg-preview-container") as HTMLDivElement;
const bgPreviewImg = document.getElementById("bg-preview-img") as HTMLImageElement;

// ---------------------------------------------------------------------------
// Saved snapshot — populated by loadConfig and updated after a successful save
// ---------------------------------------------------------------------------
let savedSnapshot: Partial<Settings> = {};

// ---------------------------------------------------------------------------
// Utility helpers
// ---------------------------------------------------------------------------
function showStatus(text: string, type: "success" | "error") {
  statusMessage.textContent = text;
  statusMessage.className = cn("status-message", "show", type);
  setTimeout(() => {
    statusMessage.classList.remove("show");
  }, 3000);
}

function updatePresetSwatchesVisuals() {
  const highlightActiveSwatch = (presetsContainer: HTMLDivElement, targetColor: string) => {
    presetsContainer.querySelectorAll(".preset-swatch").forEach((swatch) => {
      const color = swatch.getAttribute("data-color");
      swatch.classList.toggle(
        "active",
        !!color && color.toLowerCase() === targetColor.toLowerCase(),
      );
    });
  };
  highlightActiveSwatch(accentPresets, themeAccentInput.value);
  highlightActiveSwatch(lightBgPresets, themeLightBgInput.value);
  highlightActiveSwatch(darkBgPresets, themeDarkBgInput.value);
}

function checkIfChanged() {
  // Check all schema-bound fields
  const bindingChanged = SETTING_BINDINGS.some((binding) => {
    const current = getElementValue(binding);
    const original = (savedSnapshot as any)[binding.key];
    return !valuesEqual(binding, current, original);
  });

  // Check custom background (file-upload field, not in bindings)
  const backgroundChanged = currentNewTabCustomBackground !== originalNewTabCustomBackground;

  saveBtn.disabled = !bindingChanged && !backgroundChanged;
}

// ---------------------------------------------------------------------------
// Visibility toggles
// ---------------------------------------------------------------------------
function toggleSidebarRootVisibility(enabled: boolean) {
  if (sidebarRootSection) sidebarRootSection.style.display = enabled ? "block" : "none";
}

function toggleMinimalistSettings() {
  if (minimalistClockSettings)
    minimalistClockSettings.style.display =
      newTabModeSelect.value === "minimalist" ? "block" : "none";
}

function toggleCustomFontSettings() {
  if (customFontSettings)
    customFontSettings.style.display = themeFontFamilySelect.value === "Custom" ? "block" : "none";
}

// ---------------------------------------------------------------------------
// Live theme preview
// ---------------------------------------------------------------------------
function previewTheme() {
  applyTheme({
    themeAccent: themeAccentInput.value,
    themeBgLight: themeLightBgInput.value,
    themeBgDark: themeDarkBgInput.value,
    themeMode: themeModeSelect.value as "system" | "light" | "dark",
    themeFontSize: themeFontSizeSelect.value as "small" | "medium" | "large",
    themeFontFamily: themeFontFamilySelect.value,
    customFontFamily: customFontFamilyInput.value,
    customFontUrl: customFontUrlInput.value,
  });
  updatePresetSwatchesVisuals();
  checkIfChanged();
}

// ---------------------------------------------------------------------------
// Sidebar root folder dropdown
// ---------------------------------------------------------------------------
interface FolderOption {
  id: string;
  title: string;
}

function collectFolders(
  nodes: chrome.bookmarks.BookmarkTreeNode[],
  list: FolderOption[],
  depth = 0,
) {
  nodes.forEach((node) => {
    if (!node.url) {
      const prefix = "\u00A0\u00A0".repeat(depth);
      let title = node.title;
      if (node.id === "0") title = "All Bookmarks (Root)";
      else if (!title) title = `Folder ${node.id}`;
      list.push({ id: node.id, title: prefix + title });
      if (node.children) collectFolders(node.children, list, depth + 1);
    }
  });
}

async function populateFoldersDropdown() {
  try {
    const tree = await chrome.bookmarks.getTree();
    const folders: FolderOption[] = [];
    collectFolders(tree, folders);
    const sidebarRootSelect = selectEl("sidebar-root-select");
    sidebarRootSelect.innerHTML = "";
    folders.forEach((f) => {
      const option = document.createElement("option");
      option.value = f.id;
      option.textContent = f.title;
      sidebarRootSelect.appendChild(option);
    });
  } catch (error) {
    console.error("Failed to fetch bookmark folders:", error);
    selectEl("sidebar-root-select").innerHTML = `
      <option value="0">All Bookmarks (Root)</option>
      <option value="1">Bookmarks Bar</option>
      <option value="2">Other Bookmarks</option>
      <option value="3">Mobile Bookmarks</option>
    `;
  }
}

// ---------------------------------------------------------------------------
// Load / Save / Restore
// ---------------------------------------------------------------------------
async function loadConfig() {
  try {
    const settings = await getSettings();

    // Populate the sidebar dropdown before writing its value
    await populateFoldersDropdown();

    // Write all schema-bound values into the DOM
    for (const binding of SETTING_BINDINGS) {
      setElementValue(binding, (settings as any)[binding.key]);
    }

    // Handle background image (custom field)
    originalNewTabCustomBackground = settings.newTabCustomBackground ?? null;
    currentNewTabCustomBackground = originalNewTabCustomBackground;
    if (currentNewTabCustomBackground) {
      bgPreviewImg.src = currentNewTabCustomBackground;
      bgPreviewContainer.style.display = "block";
      bgClearBtn.style.display = "block";
    } else {
      bgPreviewContainer.style.display = "none";
      bgClearBtn.style.display = "none";
    }

    // Snapshot the loaded settings for dirty-check comparisons
    savedSnapshot = { ...settings };

    // Apply live theme & conditional visibility
    applyTheme({
      themeAccent: settings.themeAccent,
      themeBgLight: settings.themeBgLight,
      themeBgDark: settings.themeBgDark,
      themeMode: settings.themeMode,
      themeFontSize: settings.themeFontSize,
      themeFontFamily: settings.themeFontFamily,
      customFontFamily: settings.customFontFamily,
      customFontUrl: settings.customFontUrl,
    });

    toggleSidebarRootVisibility(settings.enableSidebar !== false);
    toggleMinimalistSettings();
    toggleCustomFontSettings();
    updatePresetSwatchesVisuals();

    const settingsContainer = document.querySelector(".settings-container") as HTMLDivElement;
    if (settingsContainer) settingsContainer.classList.remove("not-initialized");

    checkIfChanged();
  } catch (error) {
    console.error("Failed to load settings", error);
    showStatus("Failed to load configurations.", "error");
  }
}

async function saveConfig() {
  // Validate timeout separately (has range constraint)
  const timeoutEl = inputEl("timeout-input");
  const timeoutValue = parseInt(timeoutEl.value, 10);
  if (isNaN(timeoutValue) || timeoutValue < 1 || timeoutValue > 1440) {
    showStatus("Please enter a timeout between 1 and 1440 minutes.", "error");
    return;
  }

  // Build the settings object from all bindings
  const updated: Partial<Settings> = {};
  for (const binding of SETTING_BINDINGS) {
    (updated as any)[binding.key] = getElementValue(binding);
  }
  updated.newTabCustomBackground = currentNewTabCustomBackground;

  try {
    await saveSettings(updated as Settings);

    // Refresh snapshot so dirty-check resets properly
    savedSnapshot = { ...savedSnapshot, ...updated };
    originalNewTabCustomBackground = currentNewTabCustomBackground;

    checkIfChanged();
    showStatus("Configurations saved successfully!", "success");
  } catch (error) {
    console.error("Failed to save configurations", error);
    showStatus("Error saving configurations.", "error");
  }
}

async function restoreDefaults() {
  const confirmed = confirm(
    "Reset all settings to default values? This will overwrite your current configurations.",
  );
  if (!confirmed) return;

  try {
    await saveSettings(DEFAULT_SETTINGS);
    showStatus("Settings reset to defaults.", "success");
    await loadConfig();
  } catch (error) {
    console.error("Failed to reset settings", error);
    showStatus("Error resetting settings.", "error");
  }
}

// ---------------------------------------------------------------------------
// Tab navigation
// ---------------------------------------------------------------------------
function setupTabs() {
  const navTabs = document.querySelectorAll(".nav-tab") as NodeListOf<HTMLButtonElement>;
  const tabPanes = document.querySelectorAll(".tab-pane") as NodeListOf<HTMLDivElement>;

  navTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const targetPaneId = `pane-${tab.getAttribute("data-pane")}`;
      navTabs.forEach((t) => t.classList.remove("active"));
      tabPanes.forEach((p) => p.classList.remove("active"));
      tab.classList.add("active");
      const targetPane = document.getElementById(targetPaneId);
      if (targetPane) targetPane.classList.add("active");
    });
  });
}

// ---------------------------------------------------------------------------
// Color preset swatches
// ---------------------------------------------------------------------------
function setupColorPresets() {
  const attachPresets = (presetsContainer: HTMLDivElement, inputElement: HTMLInputElement) => {
    presetsContainer.querySelectorAll(".preset-swatch").forEach((swatch) => {
      swatch.addEventListener("click", () => {
        const color = swatch.getAttribute("data-color");
        if (color) {
          inputElement.value = color;
          inputElement.dispatchEvent(new Event("input"));
        }
      });
    });
  };

  attachPresets(accentPresets, themeAccentInput);
  attachPresets(lightBgPresets, themeLightBgInput);
  attachPresets(darkBgPresets, themeDarkBgInput);
}

// ---------------------------------------------------------------------------
// Dashboard statistics
// ---------------------------------------------------------------------------
async function updateDashboardStats() {
  try {
    if (typeof chrome !== "undefined" && chrome.tabs) {
      const tabs = await chrome.tabs.query({});
      const total = tabs.length;
      const hibernated = tabs.filter((t) => t.discarded).length;
      const active = total - hibernated;

      if (statTotalTabs) statTotalTabs.textContent = total.toString();
      if (statActiveTabs) statActiveTabs.textContent = active.toString();
      if (statHibernatedTabs) statHibernatedTabs.textContent = hibernated.toString();

      const savedMemoryMB = hibernated * 150;
      if (memorySavedValue) memorySavedValue.textContent = savedMemoryMB.toLocaleString();

      const savedPct = total > 0 ? Math.round((hibernated / total) * 100) : 0;
      if (memorySavedProgress) memorySavedProgress.style.width = `${savedPct}%`;
      if (memorySavedPercentage)
        memorySavedPercentage.textContent = `${savedPct}% of total tabs suspended`;
    }
  } catch (error) {
    console.error("Error updating dashboard stats:", error);
  }
}

async function hibernateInactiveNow() {
  try {
    const settings = await getSettings();
    const tabs = await chrome.tabs.query({});
    let discardCount = 0;

    let focusedWindowId: number | undefined;
    try {
      const lastFocused = await chrome.windows.getLastFocused();
      focusedWindowId = lastFocused.id;
    } catch {}

    for (const tab of tabs) {
      if (tab.id === undefined || tab.discarded) continue;
      if (!tab.url || (!tab.url.startsWith("http://") && !tab.url.startsWith("https://"))) continue;

      if (tab.active) {
        if (settings.exemptActiveOnlyFocused) {
          if (tab.windowId === focusedWindowId) continue;
        } else {
          continue;
        }
      }

      if (!tab.pinned && !settings.hibernateRegularTabs) continue;
      if (tab.pinned && !settings.hibernatePinnedTabs) continue;
      if (tab.audible && settings.exemptAudible) continue;
      if (tab.url && isHostExempt(tab.url, settings.exceptionsList)) continue;

      try {
        await chrome.tabs.discard(tab.id);
        discardCount++;
      } catch (err) {
        console.error(`Error discarding tab ${tab.id}:`, err);
      }
    }

    showStatus(`Successfully hibernated ${discardCount} inactive tabs.`, "success");
    await updateDashboardStats();
  } catch (error) {
    console.error("Error in hibernateInactiveNow:", error);
    showStatus("Failed to run hibernation sweep.", "error");
  }
}

async function wakeAllTabs() {
  try {
    const tabs = await chrome.tabs.query({});
    let reloadCount = 0;

    for (const tab of tabs) {
      if (tab.id !== undefined && tab.discarded) {
        try {
          await chrome.tabs.reload(tab.id);
          reloadCount++;
        } catch (err) {
          console.error(`Error reloading tab ${tab.id}:`, err);
        }
      }
    }

    showStatus(`Successfully resumed ${reloadCount} hibernated tabs.`, "success");
    await updateDashboardStats();
  } catch (error) {
    console.error("Error in wakeAllTabs:", error);
    showStatus("Failed to resume all tabs.", "error");
  }
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", () => {
  setupTabs();
  setupColorPresets();
  loadConfig();

  updateDashboardStats();
  setInterval(updateDashboardStats, 5000);

  if (typeof chrome !== "undefined" && chrome.tabs) {
    chrome.tabs.onCreated.addListener(updateDashboardStats);
    chrome.tabs.onRemoved.addListener(updateDashboardStats);
    chrome.tabs.onUpdated.addListener(updateDashboardStats);
  }

  if (btnHibernateNow) btnHibernateNow.addEventListener("click", hibernateInactiveNow);
  if (btnWakeAll) btnWakeAll.addEventListener("click", wakeAllTabs);

  if (testSidebarBtn) {
    testSidebarBtn.addEventListener("click", () => {
      chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT }).catch(console.error);
    });
  }

  if (bgUploadBtn) bgUploadBtn.addEventListener("click", () => bgUploadInput.click());
  if (bgUploadInput) {
    bgUploadInput.addEventListener("change", (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64 = event.target?.result as string;
        currentNewTabCustomBackground = base64;
        bgPreviewImg.src = base64;
        bgPreviewContainer.style.display = "block";
        bgClearBtn.style.display = "block";
        checkIfChanged();
      };
      reader.readAsDataURL(file);
    });
  }
  if (bgClearBtn) {
    bgClearBtn.addEventListener("click", () => {
      currentNewTabCustomBackground = null;
      bgPreviewImg.src = "";
      bgPreviewContainer.style.display = "none";
      bgClearBtn.style.display = "none";
      bgUploadInput.value = "";
      checkIfChanged();
    });
  }
});

// All schema-bound form controls fire checkIfChanged on input/change.
// Theme inputs additionally call previewTheme for live feedback.
const themeInputIds = [
  "theme-accent-input",
  "theme-light-bg-input",
  "theme-dark-bg-input",
  "theme-mode-select",
  "theme-font-size-select",
  "theme-font-family-select",
  "custom-font-family-input",
  "custom-font-url-input",
];

for (const binding of SETTING_BINDINGS) {
  if (!binding.elementId) continue;
  const el = document.getElementById(binding.elementId);
  if (!el) continue;
  const isTheme = themeInputIds.includes(binding.elementId);
  const eventName = binding.type === "checkbox" ? "change" : "input";
  el.addEventListener(eventName, () => {
    if (isTheme) {
      previewTheme();
    } else {
      checkIfChanged();
    }
    // Handle conditional UI toggles
    if (binding.key === "enableSidebar") toggleSidebarRootVisibility(enableSidebarInput.checked);
    if (binding.key === "newTabMode") toggleMinimalistSettings();
    if (binding.key === "themeFontFamily") toggleCustomFontSettings();
  });
}

// The exceptionsList textarea also triggers checkIfChanged
exceptionsInput.addEventListener("input", checkIfChanged);

saveBtn.addEventListener("click", saveConfig);
restoreBtn.addEventListener("click", restoreDefaults);
