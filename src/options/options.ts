import { getSettings, saveSettings, DEFAULT_SETTINGS } from "../storage";
import { applyTheme } from "../theme";

// State variables
let originalTimeout: number = 30;
let originalExceptions: string[] = [];
let originalExemptAudible: boolean = true;
let originalExemptActiveFocused: boolean = false;
let originalHibernateRegular: boolean = true;
let originalHibernatePinned: boolean = true;
let originalPersistPinned: boolean = true;
let originalSidebarRootFolderId: string = "0";
let originalEnableSidebar: boolean = true;

// Theme and Advanced settings state variables
let originalThemeAccent: string = "#f59f00";
let originalThemeBgLight: string = "#f7f7f7";
let originalThemeBgDark: string = "#121212";

let originalHibernateOnlyOnBattery: boolean = false;
let originalSidebarSearchAutoFocus: boolean = true;
let originalSidebarShowFavicons: boolean = true;
let originalThemeMode: "system" | "light" | "dark" = "system";
let originalThemeFontSize: "small" | "medium" | "large" = "medium";
let originalThemeFontFamily: string = "Outfit";
let originalCustomFontFamily: string = "";
let originalCustomFontUrl: string = "";
let originalNewTabMode: "dashboard" | "minimalist" = "dashboard";
let originalNewTabAutoFocusSearch: boolean = false;
let originalNewTabEnabled: boolean = true;
let originalUse24HourClock: boolean = false;
let originalShowSeconds: boolean = false;
let originalNewTabBottomGradient: boolean = false;
let originalNewTabCustomBackground: string | null = null;
let currentNewTabCustomBackground: string | null = null;

// DOM Elements
const timeoutInput = document.getElementById("timeout-input") as HTMLInputElement;
const saveBtn = document.getElementById("save-btn") as HTMLButtonElement;
const restoreBtn = document.getElementById("restore-btn") as HTMLButtonElement;
const statusMessage = document.getElementById("status-message") as HTMLDivElement;

const exemptAudibleInput = document.getElementById("exempt-audible-input") as HTMLInputElement;
const exemptActiveFocusedInput = document.getElementById(
  "exempt-active-focused-input",
) as HTMLInputElement;
const hibernateRegularInput = document.getElementById(
  "hibernate-regular-input",
) as HTMLInputElement;
const hibernatePinnedInput = document.getElementById("hibernate-pinned-input") as HTMLInputElement;
const hibernateOnlyOnBatteryInput = document.getElementById(
  "hibernate-only-on-battery-input",
) as HTMLInputElement;
const persistPinnedInput = document.getElementById("persist-pinned-input") as HTMLInputElement;
const exceptionsInput = document.getElementById("exceptions-input") as HTMLTextAreaElement;
const sidebarRootSelect = document.getElementById("sidebar-root-select") as HTMLSelectElement;
const enableSidebarInput = document.getElementById("enable-sidebar-input") as HTMLInputElement;
const sidebarSearchAutoFocusInput = document.getElementById(
  "sidebar-search-autofocus-input",
) as HTMLInputElement;
const sidebarShowFaviconsInput = document.getElementById(
  "sidebar-show-favicons-input",
) as HTMLInputElement;
const sidebarRootSection = document.getElementById("sidebar-root-section") as HTMLDivElement;

const newTabModeSelect = document.getElementById("new-tab-mode-select") as HTMLSelectElement;
const minimalistClockSettings = document.getElementById(
  "minimalist-clock-settings",
) as HTMLDivElement;
const newTabSearchAutoFocusInput = document.getElementById(
  "new-tab-search-autofocus-input",
) as HTMLInputElement;
const newTabEnabledInput = document.getElementById("new-tab-enabled-input") as HTMLInputElement;
const use24HourClockInput = document.getElementById("use-24hour-clock-input") as HTMLInputElement;
const showSecondsInput = document.getElementById("show-seconds-input") as HTMLInputElement;
const newTabBottomGradientInput = document.getElementById(
  "new-tab-bottom-gradient-input",
) as HTMLInputElement;
const bgUploadBtn = document.getElementById("bg-upload-btn") as HTMLButtonElement;
const bgUploadInput = document.getElementById("bg-upload-input") as HTMLInputElement;
const bgClearBtn = document.getElementById("bg-clear-btn") as HTMLButtonElement;
const bgPreviewContainer = document.getElementById("bg-preview-container") as HTMLDivElement;
const bgPreviewImg = document.getElementById("bg-preview-img") as HTMLImageElement;

// Theme color & preference DOM Elements
const themeAccentInput = document.getElementById("theme-accent-input") as HTMLInputElement;
const themeLightBgInput = document.getElementById("theme-light-bg-input") as HTMLInputElement;
const themeDarkBgInput = document.getElementById("theme-dark-bg-input") as HTMLInputElement;
const themeModeSelect = document.getElementById("theme-mode-select") as HTMLSelectElement;
const themeFontSizeSelect = document.getElementById("theme-font-size-select") as HTMLSelectElement;
const themeFontFamilySelect = document.getElementById(
  "theme-font-family-select",
) as HTMLSelectElement;
const customFontSettings = document.getElementById("custom-font-settings") as HTMLDivElement;
const customFontFamilyInput = document.getElementById(
  "custom-font-family-input",
) as HTMLInputElement;
const customFontUrlInput = document.getElementById("custom-font-url-input") as HTMLInputElement;

const accentPresets = document.getElementById("accent-presets") as HTMLDivElement;
const lightBgPresets = document.getElementById("light-bg-presets") as HTMLDivElement;
const darkBgPresets = document.getElementById("dark-bg-presets") as HTMLDivElement;

// Dashboard DOM Elements
const statTotalTabs = document.getElementById("stat-total-tabs") as HTMLSpanElement;
const statActiveTabs = document.getElementById("stat-active-tabs") as HTMLSpanElement;
const statHibernatedTabs = document.getElementById("stat-hibernated-tabs") as HTMLSpanElement;
const memorySavedValue = document.getElementById("memory-saved-value") as HTMLSpanElement;
const memorySavedProgress = document.getElementById("memory-saved-progress") as HTMLDivElement;
const memorySavedPercentage = document.getElementById("memory-saved-percentage") as HTMLSpanElement;


const btnHibernateNow = document.getElementById("btn-hibernate-now") as HTMLButtonElement;
const btnWakeAll = document.getElementById("btn-wake-all") as HTMLButtonElement;

// Helper to show status message
function showStatus(text: string, type: "success" | "error") {
  statusMessage.textContent = text;
  statusMessage.className = `status-message show ${type}`;
  setTimeout(() => {
    statusMessage.classList.remove("show");
  }, 3000);
}

// Compare two string arrays
function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// Parse text area lines to clean array
function getExceptionsFromInput(): string[] {
  return exceptionsInput.value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

// Update preset swatches active visual indicator based on current input values
function updatePresetSwatchesVisuals() {
  const highlightActiveSwatch = (presetsContainer: HTMLDivElement, targetColor: string) => {
    const swatches = presetsContainer.querySelectorAll(".preset-swatch");
    swatches.forEach((swatch) => {
      const color = swatch.getAttribute("data-color");
      if (color && color.toLowerCase() === targetColor.toLowerCase()) {
        swatch.classList.add("active");
      } else {
        swatch.classList.remove("active");
      }
    });
  };

  highlightActiveSwatch(accentPresets, themeAccentInput.value);
  highlightActiveSwatch(lightBgPresets, themeLightBgInput.value);
  highlightActiveSwatch(darkBgPresets, themeDarkBgInput.value);
}

// Check if current configurations differ from the saved settings
function checkIfChanged() {
  const currentTimeout = parseInt(timeoutInput.value, 10);
  const currentExemptAudible = exemptAudibleInput.checked;
  const currentExemptActiveFocused = exemptActiveFocusedInput.checked;
  const currentHibernateRegular = hibernateRegularInput.checked;
  const currentHibernatePinned = hibernatePinnedInput.checked;
  const currentHibernateOnlyOnBattery = hibernateOnlyOnBatteryInput.checked;
  const currentPersistPinned = persistPinnedInput.checked;
  const currentExceptions = getExceptionsFromInput();
  const currentSidebarRootFolderId = sidebarRootSelect.value;
  const currentEnableSidebar = enableSidebarInput.checked;
  const currentSidebarSearchAutoFocus = sidebarSearchAutoFocusInput.checked;
  const currentSidebarShowFavicons = sidebarShowFaviconsInput.checked;

  const currentThemeAccent = themeAccentInput.value;
  const currentThemeBgLight = themeLightBgInput.value;
  const currentThemeBgDark = themeDarkBgInput.value;
  const currentThemeMode = themeModeSelect.value as "system" | "light" | "dark";
  const currentThemeFontSize = themeFontSizeSelect.value as "small" | "medium" | "large";
  const currentThemeFontFamily = themeFontFamilySelect.value;
  const currentCustomFontFamily = customFontFamilyInput.value;
  const currentCustomFontUrl = customFontUrlInput.value;
  const currentNewTabMode = newTabModeSelect.value as "dashboard" | "minimalist";
  const currentNewTabAutoFocusSearch = newTabSearchAutoFocusInput.checked;
  const currentNewTabEnabled = newTabEnabledInput.checked;
  const currentUse24HourClock = use24HourClockInput.checked;
  const currentShowSeconds = showSecondsInput.checked;
  const currentNewTabBottomGradient = newTabBottomGradientInput.checked;

  const hasChanged =
    currentTimeout !== originalTimeout ||
    currentExemptAudible !== originalExemptAudible ||
    currentExemptActiveFocused !== originalExemptActiveFocused ||
    currentHibernateRegular !== originalHibernateRegular ||
    currentHibernatePinned !== originalHibernatePinned ||
    currentHibernateOnlyOnBattery !== originalHibernateOnlyOnBattery ||
    currentPersistPinned !== originalPersistPinned ||
    currentSidebarRootFolderId !== originalSidebarRootFolderId ||
    currentEnableSidebar !== originalEnableSidebar ||
    currentSidebarSearchAutoFocus !== originalSidebarSearchAutoFocus ||
    currentSidebarShowFavicons !== originalSidebarShowFavicons ||
    currentThemeAccent.toLowerCase() !== originalThemeAccent.toLowerCase() ||
    currentThemeBgLight.toLowerCase() !== originalThemeBgLight.toLowerCase() ||
    currentThemeBgDark.toLowerCase() !== originalThemeBgDark.toLowerCase() ||
    currentThemeMode !== originalThemeMode ||
    currentThemeFontSize !== originalThemeFontSize ||
    currentThemeFontFamily !== originalThemeFontFamily ||
    currentCustomFontFamily !== originalCustomFontFamily ||
    currentCustomFontUrl !== originalCustomFontUrl ||
    currentNewTabMode !== originalNewTabMode ||
    currentNewTabAutoFocusSearch !== originalNewTabAutoFocusSearch ||
    currentNewTabEnabled !== originalNewTabEnabled ||
    currentUse24HourClock !== originalUse24HourClock ||
    currentShowSeconds !== originalShowSeconds ||
    currentNewTabBottomGradient !== originalNewTabBottomGradient ||
    currentNewTabCustomBackground !== originalNewTabCustomBackground ||
    !arraysEqual(currentExceptions, originalExceptions);

  saveBtn.disabled = !hasChanged;
}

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
      // It's a folder
      const prefix = "\u00A0\u00A0".repeat(depth);
      let title = node.title;
      if (node.id === "0") {
        title = "All Bookmarks (Root)";
      } else if (!title) {
        title = `Folder ${node.id}`;
      }
      list.push({
        id: node.id,
        title: prefix + title,
      });
      if (node.children) {
        collectFolders(node.children, list, depth + 1);
      }
    }
  });
}

async function populateFoldersDropdown() {
  try {
    const tree = await chrome.bookmarks.getTree();
    const folders: FolderOption[] = [];
    collectFolders(tree, folders);

    sidebarRootSelect.innerHTML = "";
    folders.forEach((f) => {
      const option = document.createElement("option");
      option.value = f.id;
      option.textContent = f.title;
      sidebarRootSelect.appendChild(option);
    });
  } catch (error) {
    console.error("Failed to fetch bookmark folders:", error);
    sidebarRootSelect.innerHTML = `
      <option value="0">All Bookmarks (Root)</option>
      <option value="1">Bookmarks Bar</option>
      <option value="2">Other Bookmarks</option>
      <option value="3">Mobile Bookmarks</option>
    `;
  }
}

function toggleSidebarRootVisibility(enabled: boolean) {
  if (sidebarRootSection) {
    sidebarRootSection.style.display = enabled ? "block" : "none";
  }
}

function toggleMinimalistSettings() {
  if (minimalistClockSettings) {
    minimalistClockSettings.style.display =
      newTabModeSelect.value === "minimalist" ? "block" : "none";
  }
}

function toggleCustomFontSettings() {
  if (customFontSettings) {
    customFontSettings.style.display =
      themeFontFamilySelect.value === "Custom" ? "block" : "none";
  }
}

// Apply real-time preview of settings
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

// Load current configuration
async function loadConfig() {
  try {
    const settings = await getSettings();
    originalTimeout = settings.hibernationTimeout;
    originalExceptions = [...settings.exceptionsList];
    originalExemptAudible = settings.exemptAudible;
    originalExemptActiveFocused = settings.exemptActiveOnlyFocused;
    originalHibernateRegular = settings.hibernateRegularTabs;
    originalHibernatePinned = settings.hibernatePinnedTabs;
    originalPersistPinned = settings.persistPinnedTabs;
    originalSidebarRootFolderId = settings.sidebarRootFolderId || "0";
    originalEnableSidebar = settings.enableSidebar !== false;

    originalThemeAccent = settings.themeAccent || "#f59f00";
    originalThemeBgLight = settings.themeBgLight || "#f7f7f7";
    originalThemeBgDark = settings.themeBgDark || "#121212";

    originalHibernateOnlyOnBattery = settings.hibernateOnlyOnBattery || false;
    originalSidebarSearchAutoFocus = settings.sidebarSearchAutoFocus !== false;
    originalSidebarShowFavicons = settings.sidebarShowFavicons !== false;
    originalThemeMode = settings.themeMode || "system";
    originalThemeFontSize = settings.themeFontSize || "medium";
    originalThemeFontFamily = settings.themeFontFamily || "Outfit";
    originalCustomFontFamily = settings.customFontFamily || "";
    originalCustomFontUrl = settings.customFontUrl || "";
    originalNewTabMode = settings.newTabMode || "dashboard";
    originalNewTabAutoFocusSearch = settings.newTabAutoFocusSearch === true;
    originalNewTabEnabled = settings.newTabEnabled !== false;
    originalUse24HourClock = settings.use24HourClock === true;
    originalShowSeconds = settings.showSeconds === true;
    originalNewTabBottomGradient = settings.newTabBottomGradient === true;
    originalNewTabCustomBackground = settings.newTabCustomBackground || null;
    currentNewTabCustomBackground = originalNewTabCustomBackground;

    timeoutInput.value = originalTimeout.toString();
    exemptAudibleInput.checked = originalExemptAudible;
    exemptActiveFocusedInput.checked = originalExemptActiveFocused;
    hibernateRegularInput.checked = originalHibernateRegular;
    hibernatePinnedInput.checked = originalHibernatePinned;
    hibernateOnlyOnBatteryInput.checked = originalHibernateOnlyOnBattery;
    persistPinnedInput.checked = originalPersistPinned;
    exceptionsInput.value = originalExceptions.join("\n");
    enableSidebarInput.checked = originalEnableSidebar;
    sidebarSearchAutoFocusInput.checked = originalSidebarSearchAutoFocus;
    sidebarShowFaviconsInput.checked = originalSidebarShowFavicons;

    themeAccentInput.value = originalThemeAccent;
    themeLightBgInput.value = originalThemeBgLight;
    themeDarkBgInput.value = originalThemeBgDark;
    themeModeSelect.value = originalThemeMode;
    themeFontSizeSelect.value = originalThemeFontSize;
    themeFontFamilySelect.value = originalThemeFontFamily;
    customFontFamilyInput.value = originalCustomFontFamily;
    customFontUrlInput.value = originalCustomFontUrl;
    newTabModeSelect.value = originalNewTabMode;
    newTabSearchAutoFocusInput.checked = originalNewTabAutoFocusSearch;
    newTabEnabledInput.checked = originalNewTabEnabled;
    use24HourClockInput.checked = originalUse24HourClock;
    showSecondsInput.checked = originalShowSeconds;
    newTabBottomGradientInput.checked = originalNewTabBottomGradient;

    if (currentNewTabCustomBackground) {
      bgPreviewImg.src = currentNewTabCustomBackground;
      bgPreviewContainer.style.display = "block";
      bgClearBtn.style.display = "block";
    } else {
      bgPreviewContainer.style.display = "none";
      bgClearBtn.style.display = "none";
    }

    // Load dropdown folders first
    await populateFoldersDropdown();
    sidebarRootSelect.value = originalSidebarRootFolderId;

    toggleSidebarRootVisibility(originalEnableSidebar);
    toggleMinimalistSettings();
    toggleCustomFontSettings();

    // Apply theme
    applyTheme({
      themeAccent: originalThemeAccent,
      themeBgLight: originalThemeBgLight,
      themeBgDark: originalThemeBgDark,
      themeMode: originalThemeMode,
      themeFontSize: originalThemeFontSize,
      themeFontFamily: originalThemeFontFamily,
      customFontFamily: originalCustomFontFamily,
      customFontUrl: originalCustomFontUrl,
    });

    const settingsContainer = document.querySelector(".settings-container") as HTMLDivElement;
    if (settingsContainer) {
      settingsContainer.classList.remove("not-initialized");
    }

    updatePresetSwatchesVisuals();
    checkIfChanged();
  } catch (error) {
    console.error("Failed to load settings", error);
    showStatus("Failed to load configurations.", "error");
  }
}

// Save all configurations to storage
async function saveConfig() {
  const timeoutValue = parseInt(timeoutInput.value, 10);

  if (isNaN(timeoutValue) || timeoutValue < 1 || timeoutValue > 1440) {
    showStatus("Please enter a timeout between 1 and 1440 minutes.", "error");
    return;
  }

  const exceptionsList = getExceptionsFromInput();
  const exemptAudible = exemptAudibleInput.checked;
  const exemptActiveOnlyFocused = exemptActiveFocusedInput.checked;
  const hibernateRegularTabs = hibernateRegularInput.checked;
  const hibernatePinnedTabs = hibernatePinnedInput.checked;
  const hibernateOnlyOnBattery = hibernateOnlyOnBatteryInput.checked;
  const persistPinnedTabs = persistPinnedInput.checked;
  const sidebarRootFolderId = sidebarRootSelect.value;
  const enableSidebar = enableSidebarInput.checked;
  const sidebarSearchAutoFocus = sidebarSearchAutoFocusInput.checked;
  const sidebarShowFavicons = sidebarShowFaviconsInput.checked;

  const themeAccent = themeAccentInput.value;
  const themeBgLight = themeLightBgInput.value;
  const themeBgDark = themeDarkBgInput.value;
  const themeMode = themeModeSelect.value as "system" | "light" | "dark";
  const themeFontSize = themeFontSizeSelect.value as "small" | "medium" | "large";
  const themeFontFamily = themeFontFamilySelect.value;
  const customFontFamily = customFontFamilyInput.value;
  const customFontUrl = customFontUrlInput.value;
  const newTabMode = newTabModeSelect.value as "dashboard" | "minimalist";
  const newTabAutoFocusSearch = newTabSearchAutoFocusInput.checked;
  const newTabEnabled = newTabEnabledInput.checked;
  const use24HourClock = use24HourClockInput.checked;
  const showSeconds = showSecondsInput.checked;
  const newTabBottomGradient = newTabBottomGradientInput.checked;

  try {
    await saveSettings({
      hibernationTimeout: timeoutValue,
      exceptionsList,
      exemptAudible,
      exemptActiveOnlyFocused,
      hibernateRegularTabs,
      hibernatePinnedTabs,
      persistPinnedTabs,
      sidebarRootFolderId,
      enableSidebar,
      themeAccent,
      themeBgLight,
      themeBgDark,
      hibernateOnlyOnBattery,
      sidebarSearchAutoFocus,
      sidebarShowFavicons,
      themeMode,
      themeFontSize,
      themeFontFamily,
      customFontFamily,
      customFontUrl,
      newTabMode,
      newTabAutoFocusSearch,
      newTabEnabled,
      use24HourClock,
      showSeconds,
      newTabBottomGradient,
      newTabCustomBackground: currentNewTabCustomBackground,
    });

    // Update originals to prevent unsaved changes state after save
    originalTimeout = timeoutValue;
    originalExceptions = [...exceptionsList];
    originalExemptAudible = exemptAudible;
    originalExemptActiveFocused = exemptActiveOnlyFocused;
    originalHibernateRegular = hibernateRegularTabs;
    originalHibernatePinned = hibernatePinnedTabs;
    originalHibernateOnlyOnBattery = hibernateOnlyOnBattery;
    originalPersistPinned = persistPinnedTabs;
    originalSidebarRootFolderId = sidebarRootFolderId;
    originalEnableSidebar = enableSidebar;
    originalSidebarSearchAutoFocus = sidebarSearchAutoFocus;
    originalSidebarShowFavicons = sidebarShowFavicons;

    originalThemeAccent = themeAccent;
    originalThemeBgLight = themeBgLight;
    originalThemeBgDark = themeBgDark;
    originalThemeMode = themeMode;
    originalThemeFontSize = themeFontSize;
    originalThemeFontFamily = themeFontFamily;
    originalCustomFontFamily = customFontFamily;
    originalCustomFontUrl = customFontUrl;
    originalNewTabMode = newTabMode;
    originalNewTabAutoFocusSearch = newTabAutoFocusSearch;
    originalNewTabEnabled = newTabEnabled;
    originalUse24HourClock = use24HourClock;
    originalShowSeconds = showSeconds;
    originalNewTabBottomGradient = newTabBottomGradient;
    originalNewTabCustomBackground = currentNewTabCustomBackground;

    checkIfChanged();
    showStatus("Configurations saved successfully!", "success");
  } catch (error) {
    console.error("Failed to save configurations", error);
    showStatus("Error saving configurations.", "error");
  }
}

// Restore default configurations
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

// Tab navigation handler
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
      if (targetPane) {
        targetPane.classList.add("active");
      }
    });
  });
}

// Attach preset swatch listeners
function setupColorPresets() {
  const attachPresets = (presetsContainer: HTMLDivElement, inputElement: HTMLInputElement) => {
    const swatches = presetsContainer.querySelectorAll(".preset-swatch");
    swatches.forEach((swatch) => {
      swatch.addEventListener("click", () => {
        const color = swatch.getAttribute("data-color");
        if (color) {
          inputElement.value = color;
          // Dispatch input event to trigger theme update preview
          inputElement.dispatchEvent(new Event("input"));
        }
      });
    });
  };

  attachPresets(accentPresets, themeAccentInput);
  attachPresets(lightBgPresets, themeLightBgInput);
  attachPresets(darkBgPresets, themeDarkBgInput);
}

/**
 * Retrieve current tab statistics and device physical memory load,
 * updating the dashboard elements dynamically.
 */
async function updateDashboardStats() {
  try {
    // 1. Get tab counts
    if (typeof chrome !== "undefined" && chrome.tabs) {
      const tabs = await chrome.tabs.query({});
      const total = tabs.length;
      const hibernated = tabs.filter((t) => t.discarded).length;
      const active = total - hibernated;

      if (statTotalTabs) statTotalTabs.textContent = total.toString();
      if (statActiveTabs) statActiveTabs.textContent = active.toString();
      if (statHibernatedTabs) statHibernatedTabs.textContent = hibernated.toString();

      // Estimated Memory Saved (150MB per hibernated tab)
      const savedMemoryMB = hibernated * 150;
      if (memorySavedValue) memorySavedValue.textContent = savedMemoryMB.toLocaleString();

      const savedPct = total > 0 ? Math.round((hibernated / total) * 100) : 0;
      if (memorySavedProgress) memorySavedProgress.style.width = `${savedPct}%`;
      if (memorySavedPercentage) {
        memorySavedPercentage.textContent = `${savedPct}% of total tabs suspended`;
      }
    }


  } catch (error) {
    console.error("Error updating dashboard stats:", error);
  }
}

/**
 * Sweeps through all tabs to manually hibernate any inactive/non-exempt tabs immediately.
 */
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

      // Only manage HTTP/HTTPS
      if (!tab.url || (!tab.url.startsWith("http://") && !tab.url.startsWith("https://"))) {
        continue;
      }

      // Check exemptions:
      // Active check
      if (tab.active) {
        if (settings.exemptActiveOnlyFocused) {
          if (tab.windowId === focusedWindowId) continue;
        } else {
          continue;
        }
      }

      // Regular / Pinned configuration check
      if (!tab.pinned && !settings.hibernateRegularTabs) continue;
      if (tab.pinned && !settings.hibernatePinnedTabs) continue;

      // Audible check
      if (tab.audible && settings.exemptAudible) continue;

      // Exceptions list whitelist check
      if (tab.url) {
        const urlObj = new URL(tab.url);
        const host = urlObj.hostname.toLowerCase();
        const isExempt = settings.exceptionsList.some((domain) => {
          const cleanDomain = domain.trim().toLowerCase();
          if (!cleanDomain) return false;
          return host === cleanDomain || host.endsWith("." + cleanDomain);
        });
        if (isExempt) continue;
      }

      // If we got here, discard it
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

/**
 * Wakes up/reloads all currently hibernated tabs.
 */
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

// Event Listeners
document.addEventListener("DOMContentLoaded", () => {
  setupTabs();
  setupColorPresets();
  loadConfig();

  // Initial dashboard load
  updateDashboardStats();

  // Periodic statistics refresh
  setInterval(updateDashboardStats, 5000);

  // Instant refresh when tabs are created, closed, or updated
  if (typeof chrome !== "undefined" && chrome.tabs) {
    chrome.tabs.onCreated.addListener(updateDashboardStats);
    chrome.tabs.onRemoved.addListener(updateDashboardStats);
    chrome.tabs.onUpdated.addListener(updateDashboardStats);
  }

  // Quick Action triggers
  if (btnHibernateNow) {
    btnHibernateNow.addEventListener("click", hibernateInactiveNow);
  }
  if (btnWakeAll) {
    btnWakeAll.addEventListener("click", wakeAllTabs);
  }

  // New Tab settings events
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

timeoutInput.addEventListener("input", checkIfChanged);
exceptionsInput.addEventListener("input", checkIfChanged);
exemptAudibleInput.addEventListener("change", checkIfChanged);
exemptActiveFocusedInput.addEventListener("change", checkIfChanged);
hibernateRegularInput.addEventListener("change", checkIfChanged);
hibernatePinnedInput.addEventListener("change", checkIfChanged);
hibernateOnlyOnBatteryInput.addEventListener("change", checkIfChanged);
persistPinnedInput.addEventListener("change", checkIfChanged);
sidebarRootSelect.addEventListener("change", checkIfChanged);
sidebarSearchAutoFocusInput.addEventListener("change", checkIfChanged);
sidebarShowFaviconsInput.addEventListener("change", checkIfChanged);
newTabModeSelect.addEventListener("change", () => {
  toggleMinimalistSettings();
  checkIfChanged();
});
newTabSearchAutoFocusInput.addEventListener("change", checkIfChanged);
newTabEnabledInput.addEventListener("change", checkIfChanged);
use24HourClockInput.addEventListener("change", checkIfChanged);
showSecondsInput.addEventListener("change", checkIfChanged);
newTabBottomGradientInput.addEventListener("change", checkIfChanged);

enableSidebarInput.addEventListener("change", () => {
  toggleSidebarRootVisibility(enableSidebarInput.checked);
  checkIfChanged();
});

// Theme pickers input/change events for live previewing
themeAccentInput.addEventListener("input", previewTheme);
themeLightBgInput.addEventListener("input", previewTheme);
themeDarkBgInput.addEventListener("input", previewTheme);
themeModeSelect.addEventListener("change", previewTheme);
themeFontSizeSelect.addEventListener("change", previewTheme);
themeFontFamilySelect.addEventListener("change", () => {
  toggleCustomFontSettings();
  previewTheme();
});
customFontFamilyInput.addEventListener("input", previewTheme);
customFontUrlInput.addEventListener("input", previewTheme);

saveBtn.addEventListener("click", saveConfig);
restoreBtn.addEventListener("click", restoreDefaults);
