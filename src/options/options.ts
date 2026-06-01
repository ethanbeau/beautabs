import { getSettings, saveSettings, DEFAULT_SETTINGS } from "../storage";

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
const persistPinnedInput = document.getElementById("persist-pinned-input") as HTMLInputElement;
const exceptionsInput = document.getElementById("exceptions-input") as HTMLTextAreaElement;
const sidebarRootSelect = document.getElementById("sidebar-root-select") as HTMLSelectElement;
const enableSidebarInput = document.getElementById("enable-sidebar-input") as HTMLInputElement;
const sidebarRootSection = document.getElementById("sidebar-root-section") as HTMLDivElement;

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

// Check if current configurations differ from the saved settings
function checkIfChanged() {
  const currentTimeout = parseInt(timeoutInput.value, 10);
  const currentExemptAudible = exemptAudibleInput.checked;
  const currentExemptActiveFocused = exemptActiveFocusedInput.checked;
  const currentHibernateRegular = hibernateRegularInput.checked;
  const currentHibernatePinned = hibernatePinnedInput.checked;
  const currentPersistPinned = persistPinnedInput.checked;
  const currentExceptions = getExceptionsFromInput();
  const currentSidebarRootFolderId = sidebarRootSelect.value;
  const currentEnableSidebar = enableSidebarInput.checked;

  const hasChanged =
    currentTimeout !== originalTimeout ||
    currentExemptAudible !== originalExemptAudible ||
    currentExemptActiveFocused !== originalExemptActiveFocused ||
    currentHibernateRegular !== originalHibernateRegular ||
    currentHibernatePinned !== originalHibernatePinned ||
    currentPersistPinned !== originalPersistPinned ||
    currentSidebarRootFolderId !== originalSidebarRootFolderId ||
    currentEnableSidebar !== originalEnableSidebar ||
    !arraysEqual(currentExceptions, originalExceptions);

  saveBtn.disabled = !hasChanged;
}

// Pinned Baselines list rendered dynamically in background, no longer configured manually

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

    timeoutInput.value = originalTimeout.toString();
    exemptAudibleInput.checked = originalExemptAudible;
    exemptActiveFocusedInput.checked = originalExemptActiveFocused;
    hibernateRegularInput.checked = originalHibernateRegular;
    hibernatePinnedInput.checked = originalHibernatePinned;
    persistPinnedInput.checked = originalPersistPinned;
    exceptionsInput.value = originalExceptions.join("\n");
    enableSidebarInput.checked = originalEnableSidebar;

    // Load dropdown folders first
    await populateFoldersDropdown();
    sidebarRootSelect.value = originalSidebarRootFolderId;

    toggleSidebarRootVisibility(originalEnableSidebar);
    checkIfChanged();
  } catch (error) {
    console.error("Failed to load settings", error);
    showStatus("Failed to load configurations.", "error");
  }
}

// addBaseline logic removed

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
  const persistPinnedTabs = persistPinnedInput.checked;
  const sidebarRootFolderId = sidebarRootSelect.value;
  const enableSidebar = enableSidebarInput.checked;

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
    });

    // Update originals to prevent unsaved changes state after save
    originalTimeout = timeoutValue;
    originalExceptions = [...exceptionsList];
    originalExemptAudible = exemptAudible;
    originalExemptActiveFocused = exemptActiveOnlyFocused;
    originalHibernateRegular = hibernateRegularTabs;
    originalHibernatePinned = hibernatePinnedTabs;
    originalPersistPinned = persistPinnedTabs;
    originalSidebarRootFolderId = sidebarRootFolderId;
    originalEnableSidebar = enableSidebar;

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

// Event Listeners
document.addEventListener("DOMContentLoaded", loadConfig);

timeoutInput.addEventListener("input", checkIfChanged);
exceptionsInput.addEventListener("input", checkIfChanged);
exemptAudibleInput.addEventListener("change", checkIfChanged);
exemptActiveFocusedInput.addEventListener("change", checkIfChanged);
hibernateRegularInput.addEventListener("change", checkIfChanged);
hibernatePinnedInput.addEventListener("change", checkIfChanged);
persistPinnedInput.addEventListener("change", checkIfChanged);
sidebarRootSelect.addEventListener("change", checkIfChanged);

enableSidebarInput.addEventListener("change", () => {
  toggleSidebarRootVisibility(enableSidebarInput.checked);
  checkIfChanged();
});

// baseline event listeners removed

saveBtn.addEventListener("click", saveConfig);
restoreBtn.addEventListener("click", restoreDefaults);
