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

// Theme color & preference DOM Elements
const themeAccentInput = document.getElementById("theme-accent-input") as HTMLInputElement;
const themeLightBgInput = document.getElementById("theme-light-bg-input") as HTMLInputElement;
const themeDarkBgInput = document.getElementById("theme-dark-bg-input") as HTMLInputElement;
const themeModeSelect = document.getElementById("theme-mode-select") as HTMLSelectElement;
const themeFontSizeSelect = document.getElementById("theme-font-size-select") as HTMLSelectElement;

const accentPresets = document.getElementById("accent-presets") as HTMLDivElement;
const lightBgPresets = document.getElementById("light-bg-presets") as HTMLDivElement;
const darkBgPresets = document.getElementById("dark-bg-presets") as HTMLDivElement;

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

// Apply real-time preview of settings
function previewTheme() {
  applyTheme({
    themeAccent: themeAccentInput.value,
    themeBgLight: themeLightBgInput.value,
    themeBgDark: themeDarkBgInput.value,
    themeMode: themeModeSelect.value as "system" | "light" | "dark",
    themeFontSize: themeFontSizeSelect.value as "small" | "medium" | "large",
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

    // Load dropdown folders first
    await populateFoldersDropdown();
    sidebarRootSelect.value = originalSidebarRootFolderId;

    toggleSidebarRootVisibility(originalEnableSidebar);

    // Apply theme
    applyTheme({
      themeAccent: originalThemeAccent,
      themeBgLight: originalThemeBgLight,
      themeBgDark: originalThemeBgDark,
      themeMode: originalThemeMode,
      themeFontSize: originalThemeFontSize,
    });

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

// Event Listeners
document.addEventListener("DOMContentLoaded", () => {
  setupTabs();
  setupColorPresets();
  loadConfig();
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

saveBtn.addEventListener("click", saveConfig);
restoreBtn.addEventListener("click", restoreDefaults);
