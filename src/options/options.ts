import { getSettings, saveSettings, DEFAULT_SETTINGS } from "../storage";

// State variables
let currentPinnedBaselines: string[] = [];
let originalTimeout: number = 30;
let originalBaselines: string[] = [];
let originalExceptions: string[] = [];
let originalExemptAudible: boolean = true;
let originalExemptPinned: boolean = false;
let originalExemptActiveFocused: boolean = false;

// DOM Elements
const timeoutInput = document.getElementById("timeout-input") as HTMLInputElement;
const newBaselineInput = document.getElementById("new-baseline-input") as HTMLInputElement;
const addBaselineBtn = document.getElementById("add-baseline-btn") as HTMLButtonElement;
const baselinesList = document.getElementById("baselines-list") as HTMLUListElement;
const noBaselinesEl = document.getElementById("no-baselines") as HTMLDivElement;
const saveBtn = document.getElementById("save-btn") as HTMLButtonElement;
const restoreBtn = document.getElementById("restore-btn") as HTMLButtonElement;
const statusMessage = document.getElementById("status-message") as HTMLDivElement;

const exemptAudibleInput = document.getElementById("exempt-audible-input") as HTMLInputElement;
const exemptPinnedInput = document.getElementById("exempt-pinned-input") as HTMLInputElement;
const exemptActiveFocusedInput = document.getElementById(
  "exempt-active-focused-input",
) as HTMLInputElement;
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
  const currentExemptPinned = exemptPinnedInput.checked;
  const currentExemptActiveFocused = exemptActiveFocusedInput.checked;
  const currentExceptions = getExceptionsFromInput();

  const hasChanged =
    currentTimeout !== originalTimeout ||
    currentExemptAudible !== originalExemptAudible ||
    currentExemptPinned !== originalExemptPinned ||
    currentExemptActiveFocused !== originalExemptActiveFocused ||
    !arraysEqual(currentPinnedBaselines, originalBaselines) ||
    !arraysEqual(currentExceptions, originalExceptions);

  saveBtn.disabled = !hasChanged;
}

// Render the list of baseline URLs
function renderBaselines() {
  baselinesList.innerHTML = "";

  if (currentPinnedBaselines.length === 0) {
    noBaselinesEl.style.display = "block";
    checkIfChanged();
    return;
  }

  noBaselinesEl.style.display = "none";

  currentPinnedBaselines.forEach((url, index) => {
    const li = document.createElement("li");
    li.className = "baseline-item";

    const span = document.createElement("span");
    span.className = "baseline-url";
    span.textContent = url;
    span.title = url;

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "delete-btn";
    deleteBtn.textContent = "Remove";
    deleteBtn.addEventListener("click", () => {
      currentPinnedBaselines.splice(index, 1);
      renderBaselines();
      checkIfChanged();
    });

    li.appendChild(span);
    li.appendChild(deleteBtn);
    baselinesList.appendChild(li);
  });

  checkIfChanged();
}

// Load current configuration
async function loadConfig() {
  try {
    const settings = await getSettings();
    originalTimeout = settings.hibernationTimeout;
    originalBaselines = [...settings.pinnedBaselines];
    originalExceptions = [...settings.exceptionsList];
    originalExemptAudible = settings.exemptAudible;
    originalExemptPinned = settings.exemptPinned;
    originalExemptActiveFocused = settings.exemptActiveOnlyFocused;

    timeoutInput.value = originalTimeout.toString();
    exemptAudibleInput.checked = originalExemptAudible;
    exemptPinnedInput.checked = originalExemptPinned;
    exemptActiveFocusedInput.checked = originalExemptActiveFocused;
    exceptionsInput.value = originalExceptions.join("\n");

    currentPinnedBaselines = [...originalBaselines];

    renderBaselines();
    checkIfChanged();

    // Initial Add button state
    addBaselineBtn.disabled = !newBaselineInput.value.trim();
  } catch (error) {
    console.error("Failed to load settings", error);
    showStatus("Failed to load configurations.", "error");
  }
}

// Add a baseline URL
function addBaseline() {
  const urlValue = newBaselineInput.value.trim();
  if (!urlValue) return;

  try {
    // Validate it's a correct URL structure
    new URL(urlValue);

    if (currentPinnedBaselines.includes(urlValue)) {
      showStatus("URL is already registered as a baseline.", "error");
      return;
    }

    currentPinnedBaselines.push(urlValue);
    newBaselineInput.value = "";
    addBaselineBtn.disabled = true;
    renderBaselines();
    checkIfChanged();
  } catch {
    showStatus("Please enter a valid absolute URL (e.g. https://google.com).", "error");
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
  const exemptPinned = exemptPinnedInput.checked;
  const exemptActiveOnlyFocused = exemptActiveFocusedInput.checked;

  try {
    await saveSettings({
      hibernationTimeout: timeoutValue,
      pinnedBaselines: currentPinnedBaselines,
      exceptionsList,
      exemptAudible,
      exemptPinned,
      exemptActiveOnlyFocused,
    });

    // Update originals to prevent unsaved changes state after save
    originalTimeout = timeoutValue;
    originalBaselines = [...currentPinnedBaselines];
    originalExceptions = [...exceptionsList];
    originalExemptAudible = exemptAudible;
    originalExemptPinned = exemptPinned;
    originalExemptActiveFocused = exemptActiveOnlyFocused;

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
exemptPinnedInput.addEventListener("change", checkIfChanged);
exemptActiveFocusedInput.addEventListener("change", checkIfChanged);

newBaselineInput.addEventListener("input", () => {
  addBaselineBtn.disabled = !newBaselineInput.value.trim();
});

addBaselineBtn.addEventListener("click", addBaseline);

newBaselineInput.addEventListener("keypress", (e) => {
  if (e.key === "Enter") {
    addBaseline();
  }
});

saveBtn.addEventListener("click", saveConfig);
restoreBtn.addEventListener("click", restoreDefaults);
