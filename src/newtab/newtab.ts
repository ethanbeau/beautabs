import {
  applySharedTheme,
  renderSharedBreadcrumbs,
  getFaviconUrl,
  debounce,
  searchBookmarks,
  FOLDER_SVG,
  FALLBACK_PAGE_SVG,
  type BreadcrumbItem,
} from "../ui-shared";
import {
  getFolderCustomizations,
  saveFolderCustomization,
  removeFolderCustomization,
  type FolderCustomization,
} from "../storage";

// State management
let rootFolderId = "0";
let currentFolderId = "0";
let searchOriginFolderId: string | null = null;
let searchOriginHistory: BreadcrumbItem[] = [];
let newTabMode: "dashboard" | "minimalist" = "dashboard";
let use24HourClock: boolean = false;
let showSeconds: boolean = false;
const folderHistory: BreadcrumbItem[] = [];
let folderCustomizations: Record<string, FolderCustomization> = {};

// DOM Elements
const newtabContainer = document.getElementById("newtab-container") as HTMLDivElement;
const bookmarksGrid = document.getElementById("bookmarks-grid") as HTMLDivElement;
const breadcrumbsContainer = document.getElementById("breadcrumbs") as HTMLDivElement;
const searchInput = document.getElementById("search-input") as HTMLInputElement;
const clearSearchBtn = document.getElementById("clear-search-btn") as HTMLButtonElement;
const optionsBtn = document.getElementById("options-btn") as HTMLButtonElement;

const clockDisplay = document.getElementById("clock-display") as HTMLDivElement;
const greetingDisplay = document.getElementById("greeting-display") as HTMLDivElement;
const dateDisplay = document.getElementById("date-display") as HTMLDivElement;

const addItemDialog = document.getElementById("add-item-dialog") as HTMLDialogElement;
const addItemForm = document.getElementById("add-item-form") as HTMLFormElement;
const dialogTitle = document.getElementById("dialog-title") as HTMLHeadingElement;
const itemNameInput = document.getElementById("item-name") as HTMLInputElement;
const itemUrlInput = document.getElementById("item-url") as HTMLInputElement;
const urlFormGroup = document.getElementById("url-form-group") as HTMLDivElement;
const dialogCancelBtn = document.getElementById("dialog-cancel-btn") as HTMLButtonElement;

const customizeFolderDialog = document.getElementById(
  "customize-folder-dialog",
) as HTMLDialogElement;
const customizeFolderForm = document.getElementById("customize-folder-form") as HTMLFormElement;
const customizeFolderNameNode = document.getElementById("customize-folder-name") as HTMLElement;
const customizeFolderCancelBtn = document.getElementById(
  "customize-folder-cancel-btn",
) as HTMLButtonElement;
const customizeFolderClearBtn = document.getElementById(
  "customize-folder-clear-btn",
) as HTMLButtonElement;
const emojiGrid = document.getElementById("emoji-grid") as HTMLDivElement;
const colorDotGrid = document.getElementById("color-dot-grid") as HTMLDivElement;

const customContextMenu = document.getElementById("custom-context-menu") as HTMLDivElement;
const backgroundContextMenu = document.getElementById("background-context-menu") as HTMLDivElement;
const ctxOpenNewTab = document.getElementById("ctx-open-new-tab") as HTMLButtonElement;
const ctxOpenIncognito = document.getElementById("ctx-open-incognito") as HTMLButtonElement;
const ctxCopyUrl = document.getElementById("ctx-copy-url") as HTMLButtonElement;
const ctxCopyMarkdown = document.getElementById("ctx-copy-markdown") as HTMLButtonElement;
const ctxEditItem = document.getElementById("ctx-edit-item") as HTMLButtonElement;
const ctxCustomizeFolder = document.getElementById("ctx-customize-folder") as HTMLButtonElement;
const ctxDeleteItem = document.getElementById("ctx-delete-item") as HTMLButtonElement;
const ctxSep1 = document.getElementById("ctx-sep-1") as HTMLDivElement;

const searchFilters = document.getElementById("search-filters") as HTMLDivElement;

let activeSearchFilter: "all" | "folders" | "bookmarks" | "recent" = "all";
let selectedNodeId: string | null = null;
let selectedNodeUrl: string | null = null;
let selectedNodeTitle: string = "";
let activeKeyboardIndex: number = -1;

const quickStatsText = document.getElementById("quick-stats-text") as HTMLSpanElement;

function updateClock() {
  if (newTabMode !== "minimalist" && !clockDisplay) return;
  const now = new Date();
  if (clockDisplay)
    clockDisplay.textContent = now.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      second: showSeconds ? "2-digit" : undefined,
      hour12: !use24HourClock,
    });
  if (dateDisplay)
    dateDisplay.textContent = now.toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
  const hour = now.getHours();
  let greeting = "Good evening";
  if (hour < 12) greeting = "Good morning";
  else if (hour < 17) greeting = "Good afternoon";
  if (greetingDisplay) greetingDisplay.textContent = greeting;
}

function updateBreadcrumbs() {
  renderSharedBreadcrumbs(
    breadcrumbsContainer,
    folderHistory,
    folderCustomizations,
    (id, index) => {
      folderHistory.splice(index + 1);
      renderFolder(id);
    },
  );
}

function displayItems(items: chrome.bookmarks.BookmarkTreeNode[], isSearchResult = false) {
  bookmarksGrid.innerHTML = "";
  activeKeyboardIndex = -1;
  if (items.length === 0) {
    bookmarksGrid.innerHTML = `<div class="empty-state"><p>${isSearchResult ? "No results found." : "This folder is empty."}</p></div>`;
    if (quickStatsText) quickStatsText.textContent = "0 items";
    return;
  }
  if (quickStatsText)
    quickStatsText.textContent = `${items.length} item${items.length === 1 ? "" : "s"}`;
  const fragment = document.createDocumentFragment();
  items.forEach((item) => {
    if (item.id === "0") return;
    const card = document.createElement("div");
    card.className = "grid-item";
    if (!item.url) card.classList.add("folder");
    card.dataset.id = item.id;
    const iconContainer = document.createElement("div");
    iconContainer.className = "item-icon-large";
    const customization = folderCustomizations[item.id];
    if (!item.url) {
      if (customization?.emoji) {
        iconContainer.textContent = customization.emoji;
        iconContainer.style.fontSize = "1.8rem";
      } else iconContainer.innerHTML = FOLDER_SVG;
      if (customization?.color && customization.color !== "default")
        iconContainer.style.color = customization.color;
    } else {
      const img = document.createElement("img");
      img.src = getFaviconUrl(item.url, 64);
      img.alt = "";
      img.onerror = () => {
        iconContainer.innerHTML = FALLBACK_PAGE_SVG;
      };
      iconContainer.appendChild(img);
    }
    const nameLabel = document.createElement("div");
    nameLabel.className = "item-name-label";
    nameLabel.textContent = item.title || (item.url ? new URL(item.url).hostname : "Untitled");
    const urlLabel = document.createElement("div");
    urlLabel.className = "item-url-label";
    if (item.url) {
      try {
        urlLabel.textContent = new URL(item.url).hostname;
      } catch {
        urlLabel.textContent = item.url;
      }
    }
    const moreBtn = document.createElement("button");
    moreBtn.className = "item-more-btn";
    moreBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>`;
    card.appendChild(iconContainer);
    card.appendChild(nameLabel);
    if (item.url) card.appendChild(urlLabel);
    card.appendChild(moreBtn);
    card.draggable = true;
    fragment.appendChild(card);
  });
  bookmarksGrid.appendChild(fragment);
}

async function renderFolder(folderId: string, fromSearch = false) {
  currentFolderId = folderId;
  searchInput.value = "";
  searchFilters.classList.remove("visible");
  clearSearchBtn.style.display = "none";
  if (!fromSearch) {
    searchOriginFolderId = null;
    searchOriginHistory = [];
  }
  try {
    const children = await chrome.bookmarks.getChildren(folderId);
    const sorted = [...children].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    displayItems(sorted);
    updateBreadcrumbs();
  } catch (err) {
    console.error("Render folder failed:", err);
  }
}

function hideContextMenus() {
  customContextMenu.style.display = "none";
  backgroundContextMenu.style.display = "none";
}

async function performSearch() {
  const query = searchInput.value.trim();
  if (query && !searchOriginFolderId) {
    searchOriginFolderId = currentFolderId;
    searchOriginHistory = [...folderHistory];
  }
  if (newTabMode === "minimalist") {
    newtabContainer.classList.toggle("mode-dashboard", !!query);
    newtabContainer.classList.toggle("mode-minimalist", !query);
  }
  if (!query && activeSearchFilter !== "recent") {
    searchFilters.classList.remove("visible");
    clearSearchBtn.style.display = "none";
    if (searchOriginFolderId) {
      currentFolderId = searchOriginFolderId;
      folderHistory.splice(0, folderHistory.length, ...searchOriginHistory);
      searchOriginFolderId = null;
      searchOriginHistory = [];
    }
    renderFolder(currentFolderId);
    return;
  }
  searchFilters.classList.add("visible");
  searchFilters
    .querySelectorAll(".filter-chip")
    .forEach((chip) =>
      (chip as HTMLElement).classList.toggle(
        "active",
        (chip as HTMLElement).dataset.filter === activeSearchFilter,
      ),
    );
  clearSearchBtn.style.display = "block";
  try {
    const results = await searchBookmarks(query, activeSearchFilter, 100);
    displayItems(results, true);
    breadcrumbsContainer.innerHTML = `<span class="breadcrumb-item">Search Results</span>`;
  } catch (err) {
    console.error("Search failed:", err);
  }
}

async function init() {
  const res = await chrome.storage.local.get([
    "tabstasis_settings",
    "tabstasis_folder_customizations",
  ]);
  const settings = res.tabstasis_settings || {};
  folderCustomizations = res.tabstasis_folder_customizations || {};
  folderHistory.length = 0;
  newTabMode = settings.newTabMode || "dashboard";
  rootFolderId = settings.sidebarRootFolderId || "0";
  use24HourClock = settings.use24HourClock === true;
  showSeconds = settings.showSeconds === true;
  newtabContainer.classList.toggle("mode-minimalist", newTabMode === "minimalist");
  newtabContainer.classList.toggle("mode-dashboard", newTabMode !== "minimalist");
  if (settings.newTabCustomBackground) {
    document.body.style.backgroundImage = `url(${settings.newTabCustomBackground})`;
    document.body.style.backgroundSize = "cover";
    document.body.style.backgroundPosition = "center";
  }
  document.body.classList.toggle("bottom-gradient", settings.newTabBottomGradient === true);
  applySharedTheme(settings);
  newtabContainer.classList.remove("not-initialized");
  try {
    if (rootFolderId === "0") {
      folderHistory.push({ id: "0", title: "Home" });
      renderFolder("0");
    } else {
      try {
        const nodes = await chrome.bookmarks.get(rootFolderId);
        folderHistory.push({ id: rootFolderId, title: nodes?.[0]?.title || "Bookmarks" });
      } catch {
        folderHistory.push({ id: rootFolderId, title: "Bookmarks" });
      }
      renderFolder(rootFolderId);
    }
  } catch (err) {
    console.error("Initial folder render failed:", err);
    if (rootFolderId !== "0") {
      folderHistory.length = 0;
      folderHistory.push({ id: "0", title: "Home" });
      renderFolder("0");
    }
  }
  if (settings.newTabAutoFocusSearch === true) setTimeout(() => searchInput.focus(), 50);
  updateClock();
  setInterval(updateClock, 1000);
}

const debouncedPerformSearch = debounce(performSearch, 150);

bookmarksGrid.addEventListener("click", async (e) => {
  const target = e.target as HTMLElement;
  const moreBtn = target.closest(".item-more-btn");
  const card = target.closest(".grid-item") as HTMLDivElement;
  if (!card?.dataset.id) return;
  const nodes = await chrome.bookmarks.get(card.dataset.id);
  const item = nodes[0];
  if (!item) return;
  if (moreBtn) {
    e.stopPropagation();
    showContextMenu(e as unknown as MouseEvent, item);
    return;
  }
  if (item.url) window.location.href = item.url;
  else {
    folderHistory.push({ id: item.id, title: item.title || "Folder" });
    renderFolder(item.id, searchInput.value.trim().length > 0);
  }
});

bookmarksGrid.addEventListener("contextmenu", async (e) => {
  const card = (e.target as HTMLElement).closest(".grid-item") as HTMLDivElement;
  if (card?.dataset.id) {
    e.preventDefault();
    const nodes = await chrome.bookmarks.get(card.dataset.id);
    if (nodes[0]) showContextMenu(e, nodes[0]);
  }
});

bookmarksGrid.addEventListener("dragstart", (e) => {
  const card = (e.target as HTMLElement).closest(".grid-item") as HTMLDivElement;
  if (card?.dataset.id && e.dataTransfer) {
    e.dataTransfer.setData("text/plain", card.dataset.id);
    e.dataTransfer.effectAllowed = "move";
  }
});

bookmarksGrid.addEventListener("dragover", (e) => {
  const card = (e.target as HTMLElement).closest(".grid-item") as HTMLDivElement;
  if (!card) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  const rect = card.getBoundingClientRect();
  const relX = e.clientX - rect.left;
  bookmarksGrid.querySelectorAll(".grid-item").forEach((el) => {
    if (el !== card) el.classList.remove("drop-target", "drag-over-top", "drag-over-bottom");
  });
  if (card.classList.contains("folder")) {
    if (relX < rect.width * 0.2) card.classList.add("drag-over-top");
    else if (relX > rect.width * 0.8) card.classList.add("drag-over-bottom");
    else card.classList.add("drop-target");
  } else card.classList.add(relX < rect.width / 2 ? "drag-over-top" : "drag-over-bottom");
});

bookmarksGrid.addEventListener("dragleave", (e) => {
  (e.target as HTMLElement)
    .closest(".grid-item")
    ?.classList.remove("drop-target", "drag-over-top", "drag-over-bottom");
});

bookmarksGrid.addEventListener("drop", async (e) => {
  const card = (e.target as HTMLElement).closest(".grid-item") as HTMLDivElement;
  if (!card) return;
  e.preventDefault();
  const draggedId = e.dataTransfer?.getData("text/plain");
  const targetId = card.dataset.id;
  if (!draggedId || !targetId || draggedId === targetId) return;
  const isInto = card.classList.contains("drop-target");
  const isBefore = card.classList.contains("drag-over-top");
  card.classList.remove("drop-target", "drag-over-top", "drag-over-bottom");
  try {
    if (isInto) await chrome.bookmarks.move(draggedId, { parentId: targetId });
    else {
      const nodes = await chrome.bookmarks.get(targetId);
      if (nodes[0]) {
        let index = nodes[0].index ?? 0;
        if (!isBefore) index++;
        await chrome.bookmarks.move(draggedId, {
          parentId: nodes[0].parentId || currentFolderId,
          index,
        });
      }
    }
    renderFolder(currentFolderId);
  } catch (err) {
    console.error("Drop failed:", err);
  }
});

document.addEventListener("DOMContentLoaded", init);
document.addEventListener("click", hideContextMenus);
optionsBtn.addEventListener("click", () => chrome.runtime.openOptionsPage());
clearSearchBtn.addEventListener("click", () => {
  searchInput.value = "";
  activeSearchFilter = "all";
  performSearch();
  searchInput.focus();
});
searchInput.addEventListener("input", debouncedPerformSearch);
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    searchInput.value = "";
    activeSearchFilter = "all";
    performSearch();
    searchInput.blur();
  }
});
searchFilters.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest(".filter-chip") as HTMLButtonElement;
  if (btn) {
    activeSearchFilter = btn.dataset.filter as any;
    performSearch();
  }
});

ctxOpenNewTab.addEventListener(
  "click",
  () => selectedNodeUrl && window.open(selectedNodeUrl, "_blank"),
);
ctxOpenIncognito.addEventListener(
  "click",
  () => selectedNodeUrl && chrome.windows.create({ url: selectedNodeUrl, incognito: true }),
);
ctxCopyUrl.addEventListener("click", () => {
  if (selectedNodeUrl) {
    navigator.clipboard.writeText(selectedNodeUrl);
    hideContextMenus();
  }
});
ctxCopyMarkdown.addEventListener("click", () => {
  if (selectedNodeUrl) {
    navigator.clipboard.writeText(`[${selectedNodeTitle}](${selectedNodeUrl})`);
    hideContextMenus();
  }
});

ctxEditItem.addEventListener("click", () => {
  if (selectedNodeId) {
    itemNameInput.value = selectedNodeTitle;
    itemUrlInput.value = selectedNodeUrl || "";
    urlFormGroup.style.display = selectedNodeUrl ? "block" : "none";
    dialogTitle.textContent = selectedNodeUrl ? "Edit Bookmark" : "Edit Folder";
    addItemDialog.showModal();
    hideContextMenus();
  }
});

ctxCustomizeFolder.addEventListener("click", () => {
  if (selectedNodeId) {
    customizeFolderNameNode.textContent = selectedNodeTitle;
    const customization = folderCustomizations[selectedNodeId];
    emojiGrid
      .querySelectorAll(".emoji-btn")
      .forEach((btn) =>
        (btn as HTMLElement).classList.toggle(
          "active",
          (btn as HTMLButtonElement).dataset.emoji === customization?.emoji,
        ),
      );
    colorDotGrid
      .querySelectorAll(".color-dot-btn")
      .forEach((btn) =>
        (btn as HTMLElement).classList.toggle(
          "active",
          (btn as HTMLButtonElement).dataset.color === (customization?.color || "default"),
        ),
      );
    customizeFolderDialog.showModal();
    hideContextMenus();
  }
});

ctxDeleteItem.addEventListener("click", async () => {
  if (selectedNodeId && confirm(`Are you sure you want to delete "${selectedNodeTitle}"?`)) {
    if (selectedNodeUrl) await chrome.bookmarks.remove(selectedNodeId);
    else await chrome.bookmarks.removeTree(selectedNodeId);
    renderFolder(currentFolderId);
  }
  hideContextMenus();
});

addItemForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (selectedNodeId)
    await chrome.bookmarks.update(selectedNodeId, {
      title: itemNameInput.value,
      url: itemUrlInput.value,
    });
  renderFolder(currentFolderId);
  addItemDialog.close();
});

dialogCancelBtn.addEventListener("click", () => addItemDialog.close());
emojiGrid.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest(".emoji-btn") as HTMLButtonElement;
  if (btn) {
    emojiGrid.querySelectorAll(".emoji-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
  }
});
colorDotGrid.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest(".color-dot-btn") as HTMLButtonElement;
  if (btn) {
    colorDotGrid.querySelectorAll(".color-dot-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
  }
});

customizeFolderForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (selectedNodeId) {
    const activeEmojiBtn = emojiGrid.querySelector(".emoji-btn.active") as HTMLButtonElement;
    const activeColorBtn = colorDotGrid.querySelector(".color-dot-btn.active") as HTMLButtonElement;
    await saveFolderCustomization(selectedNodeId, {
      emoji: activeEmojiBtn?.dataset.emoji || (null as any),
      color: activeColorBtn?.dataset.color || "default",
    });
    folderCustomizations = await getFolderCustomizations();
    renderFolder(currentFolderId);
  }
  customizeFolderDialog.close();
});

customizeFolderCancelBtn.addEventListener("click", () => customizeFolderDialog.close());
customizeFolderClearBtn.addEventListener("click", async () => {
  if (selectedNodeId) {
    await removeFolderCustomization(selectedNodeId);
    folderCustomizations = await getFolderCustomizations();
    renderFolder(currentFolderId);
  }
  customizeFolderDialog.close();
});

function updateKeyboardSelection() {
  bookmarksGrid.querySelectorAll(".grid-item").forEach((el, i) => {
    el.classList.toggle("keyboard-selected", i === activeKeyboardIndex);
    if (i === activeKeyboardIndex) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
}

document.addEventListener("keydown", async (e) => {
  const items = bookmarksGrid.querySelectorAll(".grid-item") as NodeListOf<HTMLDivElement>;
  if (e.key === "Enter") {
    if (activeKeyboardIndex >= 0 && activeKeyboardIndex < items.length) {
      e.preventDefault();
      const selected = items[activeKeyboardIndex];
      if (selected.dataset.id) {
        const nodes = await chrome.bookmarks.get(selected.dataset.id);
        if (nodes[0].url) window.location.href = nodes[0].url;
        else {
          folderHistory.push({ id: nodes[0].id, title: nodes[0].title || "Folder" });
          renderFolder(nodes[0].id, searchInput.value.trim().length > 0);
        }
      }
    } else if (searchInput.value.trim() && items[0]?.dataset.id) {
      e.preventDefault();
      const nodes = await chrome.bookmarks.get(items[0].dataset.id);
      if (nodes[0].url) window.location.href = nodes[0].url;
      else {
        folderHistory.push({ id: nodes[0].id, title: nodes[0].title || "Folder" });
        renderFolder(nodes[0].id, true);
      }
    }
  } else if (["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.key)) {
    if (document.activeElement?.tagName === "INPUT" || !items.length) return;
    e.preventDefault();
    if (e.key === "ArrowRight") activeKeyboardIndex = (activeKeyboardIndex + 1) % items.length;
    else if (e.key === "ArrowLeft")
      activeKeyboardIndex = (activeKeyboardIndex - 1 + items.length) % items.length;
    else {
      const cols = window
        .getComputedStyle(bookmarksGrid)
        .getPropertyValue("grid-template-columns")
        .split(" ").length;
      if (e.key === "ArrowDown")
        activeKeyboardIndex = Math.min(items.length - 1, activeKeyboardIndex + cols);
      else activeKeyboardIndex = Math.max(0, activeKeyboardIndex - cols);
    }
    updateKeyboardSelection();
  }
});

function showContextMenu(e: MouseEvent, item: chrome.bookmarks.BookmarkTreeNode) {
  selectedNodeId = item.id;
  selectedNodeUrl = item.url || null;
  selectedNodeTitle = item.title || "";
  const isBookmark = !!item.url;
  ctxOpenNewTab.style.display = isBookmark ? "block" : "none";
  ctxOpenIncognito.style.display = isBookmark ? "block" : "none";
  ctxCopyUrl.style.display = isBookmark ? "block" : "none";
  ctxCopyMarkdown.style.display = isBookmark ? "block" : "none";
  ctxCustomizeFolder.style.display = isBookmark ? "none" : "block";
  ctxSep1.style.display = isBookmark ? "block" : "none";
  // Measure with visibility:hidden to avoid a reposition flash
  customContextMenu.style.visibility = "hidden";
  customContextMenu.style.display = "block";
  const rect = customContextMenu.getBoundingClientRect();
  customContextMenu.style.left = `${Math.min(e.clientX, window.innerWidth - rect.width - 8)}px`;
  customContextMenu.style.top = `${Math.min(e.clientY, window.innerHeight - rect.height - 8)}px`;
  customContextMenu.style.visibility = "";
}
