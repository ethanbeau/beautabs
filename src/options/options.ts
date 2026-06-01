import { getSettings, saveSettings, DEFAULT_SETTINGS } from "../storage";

// State variables
let originalTimeout: number = 30;
let originalExceptions: string[] = [];
let originalExemptAudible: boolean = true;
let originalExemptActiveFocused: boolean = false;
let originalHibernateRegular: boolean = true;
let originalHibernatePinned: boolean = true;
let originalPersistPinned: boolean = true;

// DOM Elements
const timeoutInput = document.getElementById("timeout-input") as HTMLInputElement;
const saveBtn = document.getElementById("save-btn") as HTMLButtonElement;
const restoreBtn = document.getElementById("restore-btn") as HTMLButtonElement;
const statusMessage = document.getElementById("status-message") as HTMLDivElement;

const exemptAudibleInput = document.getElementById("exempt-audible-input") as HTMLInputElement;
const exemptActiveFocusedInput = document.getElementById(
  "exempt-active-focused-input",
) as HTMLInputElement;
const hibernateRegularInput = document.getElementById("hibernate-regular-input") as HTMLInputElement;
const hibernatePinnedInput = document.getElementById("hibernate-pinned-input") as HTMLInputElement;
const persistPinnedInput = document.getElementById("persist-pinned-input") as HTMLInputElement;
const exceptionsInput = document.getElementById("exceptions-input") as HTMLTextAreaElement;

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

  const hasChanged =
    currentTimeout !== originalTimeout ||
    currentExemptAudible !== originalExemptAudible ||
    currentExemptActiveFocused !== originalExemptActiveFocused ||
    currentHibernateRegular !== originalHibernateRegular ||
    currentHibernatePinned !== originalHibernatePinned ||
    currentPersistPinned !== originalPersistPinned ||
    !arraysEqual(currentExceptions, originalExceptions);

  saveBtn.disabled = !hasChanged;
}

// Pinned Baselines list rendered dynamically in background, no longer configured manually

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

    timeoutInput.value = originalTimeout.toString();
    exemptAudibleInput.checked = originalExemptAudible;
    exemptActiveFocusedInput.checked = originalExemptActiveFocused;
    hibernateRegularInput.checked = originalHibernateRegular;
    hibernatePinnedInput.checked = originalHibernatePinned;
    persistPinnedInput.checked = originalPersistPinned;
    exceptionsInput.value = originalExceptions.join("\n");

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

  try {
    await saveSettings({
      hibernationTimeout: timeoutValue,
      exceptionsList,
      exemptAudible,
      exemptActiveOnlyFocused,
      hibernateRegularTabs,
      hibernatePinnedTabs,
      persistPinnedTabs,
    });

    // Update originals to prevent unsaved changes state after save
    originalTimeout = timeoutValue;
    originalExceptions = [...exceptionsList];
    originalExemptAudible = exemptAudible;
    originalExemptActiveFocused = exemptActiveOnlyFocused;
    originalHibernateRegular = hibernateRegularTabs;
    originalHibernatePinned = hibernatePinnedTabs;
    originalPersistPinned = persistPinnedTabs;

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

// baseline event listeners removed

saveBtn.addEventListener("click", saveConfig);
restoreBtn.addEventListener("click", restoreDefaults);
