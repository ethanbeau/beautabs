import { applyTheme } from "../theme";
import {
  getFolderCustomizations,
  saveFolderCustomization,
  removeFolderCustomization,
  FolderCustomization,
} from "../storage";

interface BreadcrumbItem {
  id: string;
  title: string;
}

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

// Minimalist elements
const clockDisplay = document.getElementById("clock-display") as HTMLDivElement;
const greetingDisplay = document.getElementById("greeting-display") as HTMLDivElement;
const dateDisplay = document.getElementById("date-display") as HTMLDivElement;

// Dialog elements (keeping references for context menu edit which still uses them)
const addItemDialog = document.getElementById("add-item-dialog") as HTMLDialogElement;
const addItemForm = document.getElementById("add-item-form") as HTMLFormElement;
const dialogTitle = document.getElementById("dialog-title") as HTMLHeadingElement;
const itemNameInput = document.getElementById("item-name") as HTMLInputElement;
const itemUrlInput = document.getElementById("item-url") as HTMLInputElement;
const urlFormGroup = document.getElementById("url-form-group") as HTMLDivElement;
const dialogCancelBtn = document.getElementById("dialog-cancel-btn") as HTMLButtonElement;

// Customize folder elements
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

// Context Menus
const customContextMenu = document.getElementById("custom-context-menu") as HTMLDivElement;
const backgroundContextMenu = document.getElementById("background-context-menu") as HTMLDivElement;

// Context Menu buttons
const ctxOpenNewTab = document.getElementById("ctx-open-new-tab") as HTMLButtonElement;
const ctxOpenIncognito = document.getElementById("ctx-open-incognito") as HTMLButtonElement;
const ctxCopyUrl = document.getElementById("ctx-copy-url") as HTMLButtonElement;
const ctxCopyMarkdown = document.getElementById("ctx-copy-markdown") as HTMLButtonElement;
const ctxEditItem = document.getElementById("ctx-edit-item") as HTMLButtonElement;
const ctxCustomizeFolder = document.getElementById("ctx-customize-folder") as HTMLButtonElement;
const ctxDeleteItem = document.getElementById("ctx-delete-item") as HTMLButtonElement;
const ctxSep1 = document.getElementById("ctx-sep-1") as HTMLDivElement;

// Search chips
const searchFilters = document.getElementById("search-filters") as HTMLDivElement;

let activeSearchFilter: "all" | "folders" | "bookmarks" | "recent" = "all";
let selectedNodeId: string | null = null;
let selectedNodeUrl: string | null = null;
let selectedNodeTitle: string = "";
let activeKeyboardIndex: number = -1;

// Icons
const FOLDER_SVG = `<svg viewBox="0 0 24 24" width="48" height="48"><path fill="currentColor" d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>`;
const FALLBACK_PAGE_SVG = `<svg viewBox="0 0 24 24" width="32" height="32"><path fill="currentColor" d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>`;

const quickStatsText = document.getElementById("quick-stats-text") as HTMLSpanElement;

/**
 * Generate secure Manifest V3 favicon URL
 */
function getFaviconUrl(pageUrl: string): string {
  try {
    const url = new URL(chrome.runtime.getURL("/_favicon/"));
    url.searchParams.append("pageUrl", pageUrl);
    url.searchParams.append("size", "64");
    return url.toString();
  } catch {
    return "";
  }
}

/**
 * Clock and Date updates
 */
function updateClock() {
  if (newTabMode !== "minimalist" && !clockDisplay) return;

  const now = new Date();

  // Format Time
  const timeStr = now.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: showSeconds ? "2-digit" : undefined,
    hour12: !use24HourClock,
  });
  if (clockDisplay) clockDisplay.textContent = timeStr;

  // Format Date
  const dateStr = now.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  if (dateDisplay) dateDisplay.textContent = dateStr;

  // Dynamic Greeting
  const hour = now.getHours();
  let greeting = "Good evening";
  if (hour < 12) greeting = "Good morning";
  else if (hour < 17) greeting = "Good afternoon";
  if (greetingDisplay) greetingDisplay.textContent = greeting;
}

/**
 * Breadcrumbs
 */
function updateBreadcrumbs() {
  breadcrumbsContainer.innerHTML = "";
  const fragment = document.createDocumentFragment();

  folderHistory.forEach((item, index) => {
    const isLast = index === folderHistory.length - 1;
    const span = document.createElement("span");
    span.className = `breadcrumb-item ${isLast ? "active" : ""}`;

    const customization = folderCustomizations[item.id];
    let displayTitle = item.title || "Home";
    if (customization?.emoji && item.id !== "0") {
      displayTitle = `${customization.emoji} ${displayTitle}`;
    }
    span.textContent = displayTitle;

    if (!isLast) {
      span.addEventListener("click", () => {
        folderHistory.splice(index + 1);
        renderFolder(item.id);
      });
      fragment.appendChild(span);

      const sep = document.createElement("span");
      sep.className = "breadcrumb-separator";
      sep.textContent = "/";
      fragment.appendChild(sep);
    } else {
      fragment.appendChild(span);
    }
  });

  breadcrumbsContainer.appendChild(fragment);
}

/**
 * Render items
 */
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

    // Icon
    const iconContainer = document.createElement("div");
    iconContainer.className = "item-icon-large";

    const customization = folderCustomizations[item.id];
    if (!item.url) {
      if (customization?.emoji) {
        iconContainer.textContent = customization.emoji;
        iconContainer.style.fontSize = "1.8rem";
      } else {
        iconContainer.innerHTML = FOLDER_SVG;
      }
      if (customization?.color && customization.color !== "default") {
        iconContainer.style.color = customization.color;
      }
    } else {
      const img = document.createElement("img");
      img.src = getFaviconUrl(item.url);
      img.alt = "";
      img.onerror = () => {
        iconContainer.innerHTML = FALLBACK_PAGE_SVG;
      };
      iconContainer.appendChild(img);
    }

    // Labels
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

    // Actions
    const moreBtn = document.createElement("button");
    moreBtn.className = "item-more-btn";
    moreBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>`;
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      showContextMenu(e as unknown as MouseEvent, item);
    });

    card.appendChild(iconContainer);
    card.appendChild(nameLabel);
    if (item.url) card.appendChild(urlLabel);
    card.appendChild(moreBtn);

    // Navigation
    card.addEventListener("click", () => {
      if (item.url) {
        window.location.href = item.url;
      } else {
        folderHistory.push({ id: item.id, title: item.title || "Folder" });
        renderFolder(item.id, searchInput.value.trim().length > 0);
      }
    });

    card.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      showContextMenu(e, item);
    });

    // Drag and drop
    card.draggable = true;
    card.addEventListener("dragstart", (e) => {
      if (e.dataTransfer) {
        e.dataTransfer.setData("text/plain", item.id);
        e.dataTransfer.effectAllowed = "move";
      }
    });

    card.addEventListener("dragover", (e) => {
      e.preventDefault();
      const rect = card.getBoundingClientRect();
      const relX = e.clientX - rect.left;

      card.classList.remove("drop-target", "drag-over-top", "drag-over-bottom");

      if (!item.url) {
        if (relX < rect.width * 0.2) card.classList.add("drag-over-top");
        else if (relX > rect.width * 0.8) card.classList.add("drag-over-bottom");
        else card.classList.add("drop-target");
      } else {
        if (relX < rect.width / 2) card.classList.add("drag-over-top");
        else card.classList.add("drag-over-bottom");
      }
    });

    card.addEventListener("dragleave", () => {
      card.classList.remove("drop-target", "drag-over-top", "drag-over-bottom");
    });

    card.addEventListener("drop", async (e) => {
      e.preventDefault();
      const draggedId = e.dataTransfer?.getData("text/plain");
      if (!draggedId || draggedId === item.id) return;

      const isInto = card.classList.contains("drop-target");
      const isBefore = card.classList.contains("drag-over-top");

      card.classList.remove("drop-target", "drag-over-top", "drag-over-bottom");

      try {
        if (isInto && !item.url) {
          await chrome.bookmarks.move(draggedId, { parentId: item.id });
        } else {
          const target = await chrome.bookmarks.get(item.id);
          const parentId = target[0].parentId || currentFolderId;
          let index = target[0].index ?? 0;
          if (!isBefore) index++;
          await chrome.bookmarks.move(draggedId, { parentId, index });
        }
        renderFolder(currentFolderId);
      } catch (err) {
        console.error("Drop failed:", err);
      }
    });

    fragment.appendChild(card);
  });

  bookmarksGrid.appendChild(fragment);
}

/**
 * Folder rendering
 */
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

/**
 * Context Menus
 */
function showContextMenu(e: MouseEvent, item: chrome.bookmarks.BookmarkTreeNode) {
  selectedNodeId = item.id;
  selectedNodeUrl = item.url || null;
  selectedNodeTitle = item.title || "";

  customContextMenu.style.display = "block";
  customContextMenu.style.left = `${e.clientX}px`;
  customContextMenu.style.top = `${e.clientY}px`;

  // Prevent overflow
  const rect = customContextMenu.getBoundingClientRect();
  if (rect.right > window.innerWidth)
    customContextMenu.style.left = `${window.innerWidth - rect.width - 10}px`;
  if (rect.bottom > window.innerHeight)
    customContextMenu.style.top = `${window.innerHeight - rect.height - 10}px`;

  if (item.url) {
    ctxOpenNewTab.style.display = "block";
    ctxOpenIncognito.style.display = "block";
    ctxCopyUrl.style.display = "block";
    ctxCopyMarkdown.style.display = "block";
    ctxCustomizeFolder.style.display = "none";
    ctxSep1.style.display = "block";
  } else {
    ctxOpenNewTab.style.display = "none";
    ctxOpenIncognito.style.display = "none";
    ctxCopyUrl.style.display = "none";
    ctxCopyMarkdown.style.display = "none";
    ctxCustomizeFolder.style.display = "block";
    ctxSep1.style.display = "none";
  }
}

function hideContextMenus() {
  customContextMenu.style.display = "none";
  backgroundContextMenu.style.display = "none";
}

/**
 * Search
 */
async function performSearch() {
  const query = searchInput.value.trim();

  // Capture search origin if starting a new search
  if (query && !searchOriginFolderId) {
    searchOriginFolderId = currentFolderId;
    searchOriginHistory = [...folderHistory];
  }

  if (newTabMode === "minimalist") {
    if (query) {
      newtabContainer.classList.add("mode-dashboard");
      newtabContainer.classList.remove("mode-minimalist");
    } else {
      newtabContainer.classList.add("mode-minimalist");
      newtabContainer.classList.remove("mode-dashboard");
    }
  }

  if (!query && activeSearchFilter !== "recent") {
    searchFilters.classList.remove("visible");
    clearSearchBtn.style.display = "none";

    // Restore search origin if we have one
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
  searchFilters.querySelectorAll(".filter-chip").forEach((chip) => {
    if ((chip as HTMLElement).dataset.filter === activeSearchFilter) {
      chip.classList.add("active");
    } else {
      chip.classList.remove("active");
    }
  });
  clearSearchBtn.style.display = "block";

  try {
    let results: chrome.bookmarks.BookmarkTreeNode[] = [];
    if (activeSearchFilter === "recent") {
      results = await chrome.bookmarks.getRecent(100);
      if (query) {
        const q = query.toLowerCase();
        results = results.filter(
          (i) => i.title.toLowerCase().includes(q) || i.url?.toLowerCase().includes(q),
        );
      }
    } else {
      results = await chrome.bookmarks.search(query);
      if (activeSearchFilter === "folders") results = results.filter((i) => !i.url);
      else if (activeSearchFilter === "bookmarks") results = results.filter((i) => !!i.url);
    }

    displayItems(results, true);

    breadcrumbsContainer.innerHTML = `<span class="breadcrumb-item">Search Results</span>`;
  } catch (err) {
    console.error("Search failed:", err);
  }
}

/**
 * Initialization
 */
async function init() {
  const res = await chrome.storage.local.get([
    "tabstasis_settings",
    "tabstasis_folder_customizations",
  ]);
  const settings = res.tabstasis_settings || {};
  folderCustomizations = res.tabstasis_folder_customizations || {};

  // Clear state for re-init
  folderHistory.length = 0;

  newTabMode = settings.newTabMode || "dashboard";
  rootFolderId = settings.sidebarRootFolderId || "0";
  use24HourClock = settings.use24HourClock === true;
  showSeconds = settings.showSeconds === true;

  if (newTabMode === "minimalist") {
    newtabContainer.classList.add("mode-minimalist");
    newtabContainer.classList.remove("mode-dashboard");
  } else {
    newtabContainer.classList.add("mode-dashboard");
    newtabContainer.classList.remove("mode-minimalist");
  }

  // Apply custom background if exists
  if (settings.newTabCustomBackground) {
    document.body.style.backgroundImage = `url(${settings.newTabCustomBackground})`;
    document.body.style.backgroundSize = "cover";
    document.body.style.backgroundPosition = "center";
  }

  // Bottom gradient
  if (settings.newTabBottomGradient === true) {
    document.body.classList.add("bottom-gradient");
  } else {
    document.body.classList.remove("bottom-gradient");
  }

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

  // Reveal UI immediately after settings and theme are ready
  newtabContainer.classList.remove("not-initialized");

  // Populate folder history and render
  try {
    if (rootFolderId === "0") {
      folderHistory.push({ id: "0", title: "Home" });
      renderFolder("0");
    } else {
      try {
        const nodes = await chrome.bookmarks.get(rootFolderId);
        if (nodes && nodes.length > 0) {
          folderHistory.push({ id: rootFolderId, title: nodes[0].title || "Bookmarks" });
        } else {
          folderHistory.push({ id: rootFolderId, title: "Bookmarks" });
        }
      } catch {
        folderHistory.push({ id: rootFolderId, title: "Bookmarks" });
      }
      renderFolder(rootFolderId);
    }
  } catch (err) {
    console.error("Initial folder render failed, falling back to Home:", err);
    if (rootFolderId !== "0") {
      folderHistory.length = 0;
      folderHistory.push({ id: "0", title: "Home" });
      renderFolder("0");
    }
  }

  if (settings.newTabAutoFocusSearch === true) {
    // A small delay to ensure element is focusable
    setTimeout(() => {
      searchInput.focus();
      if (document.activeElement !== searchInput) {
        searchInput.focus();
      }
    }, 50);
  }

  updateClock();
  setInterval(updateClock, 1000);
}

// Event Listeners
document.addEventListener("DOMContentLoaded", init);
document.addEventListener("click", hideContextMenus);

optionsBtn.addEventListener("click", () => chrome.runtime.openOptionsPage());

clearSearchBtn.addEventListener("click", () => {
  searchInput.value = "";
  activeSearchFilter = "all";
  performSearch();
  searchInput.focus();
});

searchInput.addEventListener("input", performSearch);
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
    searchFilters.querySelectorAll(".filter-chip").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    activeSearchFilter = btn.dataset.filter as any;
    performSearch();
  }
});

// Context Menu Actions
ctxOpenNewTab.addEventListener("click", () => {
  if (selectedNodeUrl) window.open(selectedNodeUrl, "_blank");
});

ctxOpenIncognito.addEventListener("click", () => {
  if (selectedNodeUrl) chrome.windows.create({ url: selectedNodeUrl, incognito: true });
});

ctxCopyUrl.addEventListener("click", () => {
  if (selectedNodeUrl) {
    navigator.clipboard.writeText(selectedNodeUrl);
    hideContextMenus();
  }
});

ctxCopyMarkdown.addEventListener("click", () => {
  if (selectedNodeUrl) {
    const md = `[${selectedNodeTitle}](${selectedNodeUrl})`;
    navigator.clipboard.writeText(md);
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
    // Highlight existing emoji/color if any
    const customization = folderCustomizations[selectedNodeId];
    emojiGrid.querySelectorAll(".emoji-btn").forEach((btn) => {
      btn.classList.toggle(
        "active",
        (btn as HTMLButtonElement).dataset.emoji === customization?.emoji,
      );
    });
    colorDotGrid.querySelectorAll(".color-dot-btn").forEach((btn) => {
      btn.classList.toggle(
        "active",
        (btn as HTMLButtonElement).dataset.color === (customization?.color || "default"),
      );
    });
    customizeFolderDialog.showModal();
    hideContextMenus();
  }
});

ctxDeleteItem.addEventListener("click", async () => {
  if (selectedNodeId) {
    const confirmed = confirm(`Are you sure you want to delete "${selectedNodeTitle}"?`);
    if (confirmed) {
      if (selectedNodeUrl) {
        await chrome.bookmarks.remove(selectedNodeId);
      } else {
        await chrome.bookmarks.removeTree(selectedNodeId);
      }
      renderFolder(currentFolderId);
    }
    hideContextMenus();
  }
});

addItemForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (selectedNodeId) {
    const title = itemNameInput.value;
    const url = itemUrlInput.value;
    await chrome.bookmarks.update(selectedNodeId, { title, url });
    renderFolder(currentFolderId);
  }
  addItemDialog.close();
});

dialogCancelBtn.addEventListener("click", () => addItemDialog.close());

// Emoji selection
emojiGrid.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest(".emoji-btn") as HTMLButtonElement;
  if (btn) {
    emojiGrid.querySelectorAll(".emoji-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
  }
});

// Color selection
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
    const emoji = activeEmojiBtn ? activeEmojiBtn.dataset.emoji || null : null;
    const color = activeColorBtn ? activeColorBtn.dataset.color || "default" : "default";

    await saveFolderCustomization(selectedNodeId, { emoji, color });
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

// Background context menu
document.addEventListener("contextmenu", (e) => {
  if (
    (e.target as HTMLElement).closest(".grid-item") ||
    (e.target as HTMLElement).closest(".custom-dialog")
  )
    return;
  e.preventDefault();
  // We keep the bg context menu but remove creation options
  // backgroundContextMenu.style.display = "block";
  // backgroundContextMenu.style.left = `${e.clientX}px`;
  // backgroundContextMenu.style.top = `${e.clientY}px`;
});

// Keyboard navigation
function updateKeyboardSelection() {
  const items = bookmarksGrid.querySelectorAll(".grid-item") as NodeListOf<HTMLDivElement>;
  items.forEach((item, index) => {
    if (index === activeKeyboardIndex) {
      item.classList.add("keyboard-selected");
      item.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else {
      item.classList.remove("keyboard-selected");
    }
  });
}

document.addEventListener("keydown", async (e) => {
  const items = bookmarksGrid.querySelectorAll(".grid-item") as NodeListOf<HTMLDivElement>;

  if (e.key === "Enter") {
    if (activeKeyboardIndex >= 0 && activeKeyboardIndex < items.length) {
      e.preventDefault();
      const selected = items[activeKeyboardIndex];
      const id = selected.dataset.id;
      if (id) {
        const nodes = await chrome.bookmarks.get(id);
        const item = nodes[0];
        if (item.url) {
          window.location.href = item.url;
        } else {
          folderHistory.push({ id: item.id, title: item.title || "Folder" });
          renderFolder(item.id, searchInput.value.trim().length > 0);
        }
      }
    } else if (searchInput.value.trim()) {
      // Open first search result (bookmark or folder)
      e.preventDefault();
      const firstResult = items[0];

      if (firstResult) {
        const id = firstResult.dataset.id;
        if (id) {
          const nodes = await chrome.bookmarks.get(id);
          const item = nodes[0];
          if (item) {
            if (item.url) {
              window.location.href = item.url;
            } else {
              folderHistory.push({ id: item.id, title: item.title || "Folder" });
              renderFolder(item.id, true);
            }
          }
        }
      }
    }
  } else if (e.key === "ArrowRight") {
    if (document.activeElement?.tagName === "INPUT") return;
    e.preventDefault();
    if (items.length === 0) return;
    activeKeyboardIndex = (activeKeyboardIndex + 1) % items.length;
    updateKeyboardSelection();
  } else if (e.key === "ArrowLeft") {
    if (document.activeElement?.tagName === "INPUT") return;
    e.preventDefault();
    if (items.length === 0) return;
    activeKeyboardIndex = (activeKeyboardIndex - 1 + items.length) % items.length;
    updateKeyboardSelection();
  } else if (e.key === "ArrowDown") {
    if (document.activeElement?.tagName === "INPUT") return;
    e.preventDefault();
    if (items.length === 0) return;
    // Grid math
    const grid = bookmarksGrid;
    const style = window.getComputedStyle(grid);
    const columns = style.getPropertyValue("grid-template-columns").split(" ").length;
    activeKeyboardIndex = Math.min(items.length - 1, activeKeyboardIndex + columns);
    updateKeyboardSelection();
  } else if (e.key === "ArrowUp") {
    if (document.activeElement?.tagName === "INPUT") return;
    e.preventDefault();
    if (items.length === 0) return;
    const grid = bookmarksGrid;
    const style = window.getComputedStyle(grid);
    const columns = style.getPropertyValue("grid-template-columns").split(" ").length;
    activeKeyboardIndex = Math.max(0, activeKeyboardIndex - columns);
    updateKeyboardSelection();
  }
});
