import {
  getFolderCustomizations,
  saveFolderCustomization,
  removeFolderCustomization,
} from "../storage";
import {
  EMPTY_SEARCH_SVG,
  debounce,
  renderSharedBreadcrumbs,
  applySharedTheme,
  searchBookmarks,
  type BreadcrumbItem,
} from "../ui-shared";

import { type FolderCustomization } from "../storage";
import { createBookmarkCard } from "../ui/components/bookmark-card";
import { setupContextMenu } from "../ui/components/context-menu";

// State management
let rootFolderId = "0";
let currentFolderId = "0";
let searchOriginFolderId: string | null = null;
let searchOriginHistory: BreadcrumbItem[] = [];
let sidebarShowFavicons = true;
const folderHistory: BreadcrumbItem[] = [];
let folderCustomizations: Record<string, FolderCustomization> = {};

// DOM Elements
const bookmarksList = document.getElementById("bookmarks-list") as HTMLDivElement;
const breadcrumbsContainer = document.getElementById("breadcrumbs") as HTMLDivElement;
const searchInput = document.getElementById("search-input") as HTMLInputElement;
const clearSearchBtn = document.getElementById("clear-search-btn") as HTMLButtonElement;
const settingsBtn = document.getElementById("settings-btn") as HTMLButtonElement;
const shortcutLinkBtn = document.getElementById("shortcut-link-btn") as HTMLButtonElement;
const addBookmarkBtn = document.getElementById("add-bookmark-btn") as HTMLButtonElement;
const addFolderBtn = document.getElementById("add-folder-btn") as HTMLButtonElement;
const addItemDialog = document.getElementById("add-item-dialog") as HTMLDialogElement;
const addItemForm = document.getElementById("add-item-form") as HTMLFormElement;
const dialogTitle = document.getElementById("dialog-title") as HTMLHeadingElement;
const dialogFolderName = document.getElementById("dialog-folder-name") as HTMLElement;
const itemNameInput = document.getElementById("item-name") as HTMLInputElement;
const itemUrlInput = document.getElementById("item-url") as HTMLInputElement;
const urlFormGroup = document.getElementById("url-form-group") as HTMLDivElement;
const dialogCancelBtn = document.getElementById("dialog-cancel-btn") as HTMLButtonElement;

let addMode: "bookmark" | "folder" = "bookmark";
let selectedNodeId: string | null = null;
let selectedNodeUrl: string | null = null;
let selectedNodeTitle: string = "";
let dialogMode: "add" | "edit" = "add";

const { show: showContextMenu, hide: hideContextMenu } = setupContextMenu({
  container: document.getElementById("custom-context-menu") as HTMLDivElement,
  items: [
    {
      id: "open-new-tab",
      label: "Open in new tab",
      shouldShow: (item) => !!item.url,
      onClick: (item) => chrome.tabs.create({ url: item.url }),
    },
    {
      id: "open-incognito",
      label: "Open in incognito",
      shouldShow: (item) => !!item.url,
      onClick: (item) => chrome.windows.create({ url: item.url, incognito: true }),
    },
    {
      id: "copy-url",
      label: "Copy link address",
      shouldShow: (item) => !!item.url,
      onClick: (item) => navigator.clipboard.writeText(item.url!),
    },
    {
      id: "copy-markdown",
      label: "Copy as Markdown",
      shouldShow: (item) => !!item.url,
      onClick: (item) => navigator.clipboard.writeText(`[${item.title || item.url}](${item.url})`),
    },
    {
      id: "sep-1",
      label: "",
      shouldShow: (item) => !!item.url,
      onClick: () => {},
    },
    {
      id: "edit-item",
      label: "Rename / Edit",
      onClick: (item) => {
        selectedNodeId = item.id;
        selectedNodeUrl = item.url || null;
        selectedNodeTitle = item.title || "";
        dialogMode = "edit";
        dialogTitle.textContent = item.url ? "Edit Bookmark" : "Rename Folder";
        itemNameInput.value = selectedNodeTitle;
        itemUrlInput.value = selectedNodeUrl || "";
        urlFormGroup.style.display = item.url ? "block" : "none";
        addItemDialog.showModal();
      },
    },
    {
      id: "customize-folder",
      label: "Customize folder",
      shouldShow: (item) => !item.url,
      onClick: async (item) => {
        selectedNodeId = item.id;
        customizeFolderNameNode.textContent = item.title || "Untitled";
        const customization = folderCustomizations[item.id] || {};
        emojiGrid.querySelectorAll(".emoji-btn").forEach((btn) => {
          btn.classList.toggle(
            "active",
            (btn as HTMLElement).dataset.emoji === customization.emoji,
          );
        });
        colorDotGrid.querySelectorAll(".color-dot-btn").forEach((btn) => {
          btn.classList.toggle(
            "active",
            (btn as HTMLElement).dataset.color === (customization.color || "default"),
          );
        });
        customizeFolderDialog.showModal();
      },
    },
    {
      id: "sep-2",
      label: "",
      onClick: () => {},
    },
    {
      id: "delete-item",
      label: "Delete",
      className: "text-danger",
      onClick: (item) => deleteBookmark(item),
    },
  ],
});

const backgroundContextMenu = document.getElementById("background-context-menu") as HTMLDivElement;
const bgCtxAddBookmark = document.getElementById("bg-ctx-add-bookmark") as HTMLButtonElement;
const bgCtxAddFolder = document.getElementById("bg-ctx-add-folder") as HTMLButtonElement;

function hideBackgroundContextMenu() {
  backgroundContextMenu.style.display = "none";
}

function hideAllContextMenus() {
  hideContextMenu();
  hideBackgroundContextMenu();
}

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

const searchFilters = document.getElementById("search-filters") as HTMLDivElement;

let activeSearchFilter: "all" | "folders" | "bookmarks" | "recent" = "all";
let selectedEmoji: string = "📁";
let selectedColor: string = "default";
let activeKeyboardIndex: number = -1;

function displayItems(items: chrome.bookmarks.BookmarkTreeNode[], isSearchResult = false) {
  bookmarksList.innerHTML = "";
  activeKeyboardIndex = -1;
  if (items.length === 0) {
    showEmptyState(isSearchResult ? "No matching bookmarks found." : "This folder is empty.");
    return;
  }
  const fragment = document.createDocumentFragment();
  items.forEach((item) => {
    if (item.id === "0") return;

    const card = createBookmarkCard({
      item,
      customization: folderCustomizations[item.id],
      isSearchResult,
      searchQuery: searchInput.value.trim(),
      variant: "list",
      showFavicons: sidebarShowFavicons,
      onContextMenu: (e, item) => showContextMenu(e, item),
      onDelete: (item) => deleteBookmark(item),
    });

    fragment.appendChild(card);
  });
  bookmarksList.appendChild(fragment);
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
    async (draggedId, targetId) => {
      try {
        await chrome.bookmarks.move(draggedId, { parentId: targetId });
        renderFolder(currentFolderId);
      } catch (error) {
        console.error(`Error moving bookmark ${draggedId} to breadcrumb ${targetId}:`, error);
      }
    },
  );
}

async function renderFolder(folderId: string, fromSearch = false) {
  try {
    currentFolderId = folderId;
    searchInput.value = "";
    clearSearchBtn.style.display = "none";
    if (!fromSearch) {
      searchOriginFolderId = null;
      searchOriginHistory = [];
    }
    searchFilters.style.display = "none";
    activeSearchFilter = "all";
    searchFilters
      .querySelectorAll(".filter-chip")
      .forEach((chip) =>
        chip.classList.toggle("active", chip.getAttribute("data-filter") === "all"),
      );
    const isRoot = folderId === "0";
    if (addBookmarkBtn) addBookmarkBtn.disabled = isRoot;
    if (addFolderBtn) addFolderBtn.disabled = isRoot;
    const children = await chrome.bookmarks.getChildren(folderId);
    const sortedChildren = [...children].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    displayItems(sortedChildren);
    updateBreadcrumbs();
  } catch (error) {
    console.error(`Error rendering folder ${folderId}:`, error);
    if (folderId !== rootFolderId) renderFolder(rootFolderId);
    else if (folderId !== "0") renderFolder("0");
    else showEmptyState("No bookmarks found.");
  }
}

function showEmptyState(message: string) {
  bookmarksList.innerHTML = `<div class="empty-state">${EMPTY_SEARCH_SVG}<p>${message}</p></div>`;
}

async function performSearch() {
  const query = searchInput.value.trim();
  if (query && !searchOriginFolderId) {
    searchOriginFolderId = currentFolderId;
    searchOriginHistory = [...folderHistory];
  }
  if (query || activeSearchFilter === "recent") {
    searchFilters.style.display = "flex";
    searchFilters
      .querySelectorAll(".filter-chip")
      .forEach((chip) =>
        chip.classList.toggle("active", chip.getAttribute("data-filter") === activeSearchFilter),
      );
  } else searchFilters.style.display = "none";

  if (!query && activeSearchFilter !== "recent") {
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
  clearSearchBtn.style.display = query ? "block" : "none";
  try {
    const results = await searchBookmarks(query, activeSearchFilter, 40);
    displayItems(results, true);
    const displayQuery = query ? `"${query}"` : "Recent Bookmarks";
    breadcrumbsContainer.innerHTML = `<span class="breadcrumb-item" id="search-back-btn">Back</span><span class="breadcrumb-separator">/</span><span class="breadcrumb-item active">Search: ${displayQuery}</span>`;
    document.getElementById("search-back-btn")?.addEventListener("click", () => {
      searchInput.value = "";
      clearSearchBtn.style.display = "none";
      activeSearchFilter = "all";
      searchFilters.style.display = "none";
      renderFolder(currentFolderId);
    });
  } catch (error) {
    console.error("Error searching bookmarks:", error);
    showEmptyState("Search failed.");
  }
}

async function initializeSidebar() {
  try {
    const result = await chrome.storage.local.get([
      "beautabs_settings",
      "beautabs_folder_customizations",
    ]);
    const settings = result.beautabs_settings || {};
    if (settings.enableSidebar === false) {
      window.close();
      return;
    }
    rootFolderId = settings.sidebarRootFolderId || "0";
    sidebarShowFavicons = settings.sidebarShowFavicons !== false;
    folderCustomizations = result.beautabs_folder_customizations || {};
    applySharedTheme(settings);
    folderHistory.length = 0;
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
    if (settings.sidebarSearchAutoFocus !== false) setTimeout(() => searchInput.focus(), 100);
  } catch (error) {
    console.error("Failed to initialize sidepanel:", error);
    folderHistory.push({ id: "0", title: "Home" });
    renderFolder("0");
  }
}

function showBackgroundContextMenu(e: MouseEvent) {
  hideAllContextMenus();
  const isRoot = currentFolderId === "0";
  bgCtxAddBookmark.disabled = isRoot;
  bgCtxAddFolder.disabled = isRoot;
  bgCtxAddBookmark.classList.toggle("disabled", isRoot);
  bgCtxAddFolder.classList.toggle("disabled", isRoot);
  backgroundContextMenu.style.display = "block";
  const menuWidth = 160;
  const menuHeight = 100;
  let x = Math.min(e.clientX, window.innerWidth - menuWidth - 8);
  let y = Math.min(e.clientY, window.innerHeight - menuHeight - 8);
  backgroundContextMenu.style.left = `${x}px`;
  backgroundContextMenu.style.top = `${y}px`;
}

async function deleteBookmark(item: chrome.bookmarks.BookmarkTreeNode) {
  try {
    if (
      confirm(
        !item.url
          ? `Are you sure you want to delete folder "${item.title}"?`
          : `Are you sure you want to delete bookmark "${item.title}"?`,
      )
    ) {
      if (!item.url) await chrome.bookmarks.removeTree(item.id);
      else await chrome.bookmarks.remove(item.id);
      renderFolder(currentFolderId);
    }
  } catch (error) {
    console.error("Error deleting bookmark:", error);
  }
}

bookmarksList.addEventListener("click", async (e) => {
  const target = e.target as HTMLElement;
  const listItem = target.closest(".list-item") as HTMLAnchorElement;

  if (listItem && listItem.dataset.id) {
    const isFolder = listItem.classList.contains("folder");
    const isNormalClick = !e.ctrlKey && !e.metaKey && e.button !== 1;

    // Prevent default synchronously to avoid double-opening or navigation to "#"
    if (isFolder || isNormalClick) {
      e.preventDefault();
    }

    const nodes = await chrome.bookmarks.get(listItem.dataset.id);
    const item = nodes[0];
    if (!item) return;

    if (item.url) {
      if (isNormalClick) {
        chrome.tabs.create({ url: item.url });
      }
    } else {
      folderHistory.push({ id: item.id, title: item.title || "Folder" });
      renderFolder(item.id, searchInput.value.trim().length > 0);
    }
  }
});

bookmarksList.addEventListener("contextmenu", (e) => {
  const listItem = (e.target as HTMLElement).closest(".list-item") as HTMLAnchorElement;
  if (listItem && !e.shiftKey) {
    e.preventDefault();
    hideAllContextMenus();
    if (listItem.dataset.id)
      chrome.bookmarks
        .get(listItem.dataset.id)
        .then((nodes) => nodes[0] && showContextMenu(e, nodes[0]));
  }
});

bookmarksList.addEventListener("dragstart", (e) => {
  hideAllContextMenus();
  const listItem = (e.target as HTMLElement).closest(".list-item") as HTMLAnchorElement;
  if (listItem && e.dataTransfer && listItem.dataset.id) {
    e.dataTransfer.setData("text/plain", listItem.dataset.id);
    e.dataTransfer.effectAllowed = "move";
    document.body.classList.add("sidebar-dragging");
  }
});

bookmarksList.addEventListener("dragend", () => document.body.classList.remove("sidebar-dragging"));

bookmarksList.addEventListener("dragover", (e) => {
  const listItem = (e.target as HTMLElement).closest(".list-item") as HTMLAnchorElement;
  if (!listItem) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  const rect = listItem.getBoundingClientRect();
  const relativeY = e.clientY - rect.top;
  const isFolder = listItem.classList.contains("folder");
  bookmarksList
    .querySelectorAll(".list-item")
    .forEach((el) => el.classList.remove("drop-target", "drag-over-top", "drag-over-bottom"));
  if (isFolder) {
    if (relativeY < 8) listItem.classList.add("drag-over-top");
    else if (relativeY > rect.height - 8) listItem.classList.add("drag-over-bottom");
    else listItem.classList.add("drop-target");
  } else listItem.classList.add(relativeY < rect.height / 2 ? "drag-over-top" : "drag-over-bottom");
});

bookmarksList.addEventListener("dragleave", (e) => {
  (e.target as HTMLElement)
    .closest(".list-item")
    ?.classList.remove("drop-target", "drag-over-top", "drag-over-bottom");
});

bookmarksList.addEventListener("drop", async (e) => {
  const listItem = (e.target as HTMLElement).closest(".list-item") as HTMLAnchorElement;
  if (!listItem) return;
  e.preventDefault();
  const isTop = listItem.classList.contains("drag-over-top");
  const isBottom = listItem.classList.contains("drag-over-bottom");
  const isInto = listItem.classList.contains("drop-target");
  listItem.classList.remove("drop-target", "drag-over-top", "drag-over-bottom");
  const draggedId = e.dataTransfer?.getData("text/plain");
  const targetId = listItem.dataset.id;
  if (!draggedId || !targetId || draggedId === targetId) return;
  try {
    if (isInto) await chrome.bookmarks.move(draggedId, { parentId: targetId });
    else if (isTop || isBottom) {
      const nodes = await chrome.bookmarks.get(targetId);
      if (nodes?.[0]) {
        let index = nodes[0].index ?? 0;
        if (isBottom) index++;
        await chrome.bookmarks.move(draggedId, {
          parentId: nodes[0].parentId || currentFolderId,
          index: Math.max(0, index),
        });
      }
    }
    renderFolder(currentFolderId);
  } catch (error) {
    console.error("Error moving node in drag and drop:", error);
  }
});

document.addEventListener("contextmenu", (e) => {
  if (e.shiftKey) return;
  const target = e.target as HTMLElement;
  if (target.closest(".list-item")) return;
  if (target.closest(".list-container")) {
    e.preventDefault();
    showBackgroundContextMenu(e);
  } else {
    hideAllContextMenus();
  }
});

// Close background context menu on any document click
document.addEventListener("click", () => {
  hideBackgroundContextMenu();
});

// Close background context menu on scroll and resize
document.addEventListener("scroll", hideBackgroundContextMenu, true);
window.addEventListener("resize", hideBackgroundContextMenu);

// Close all context menus on Escape key press
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    hideAllContextMenus();
  }
});

emojiGrid.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest(".emoji-btn") as HTMLButtonElement;
  if (btn) {
    selectedEmoji = btn.dataset.emoji || "📁";
    updateCustomizeGridHighlights();
  }
});

colorDotGrid.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest(".color-dot-btn") as HTMLButtonElement;
  if (btn) {
    selectedColor = btn.dataset.color || "default";
    updateCustomizeGridHighlights();
  }
});

function updateCustomizeGridHighlights() {
  emojiGrid
    .querySelectorAll(".emoji-btn")
    .forEach((btn) =>
      (btn as HTMLElement).classList.toggle(
        "active",
        (btn as HTMLElement).dataset.emoji === selectedEmoji,
      ),
    );
  colorDotGrid
    .querySelectorAll(".color-dot-btn")
    .forEach((btn) =>
      (btn as HTMLElement).classList.toggle(
        "active",
        (btn as HTMLElement).dataset.color === selectedColor,
      ),
    );
}

customizeFolderCancelBtn.addEventListener("click", () => customizeFolderDialog.close());
customizeFolderClearBtn.addEventListener("click", async () => {
  if (selectedNodeId) {
    await removeFolderCustomization(selectedNodeId);
    folderCustomizations = await getFolderCustomizations();
    customizeFolderDialog.close();
    renderFolder(currentFolderId);
  }
});

customizeFolderForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (selectedNodeId) {
    await saveFolderCustomization(selectedNodeId, { emoji: selectedEmoji, color: selectedColor });
    folderCustomizations = await getFolderCustomizations();
    customizeFolderDialog.close();
    renderFolder(currentFolderId);
  }
});

const debouncedPerformSearch = debounce(performSearch, 150);
searchInput.addEventListener("input", debouncedPerformSearch);

searchInput.addEventListener("keydown", async (e) => {
  const listItems = bookmarksList.querySelectorAll(".list-item") as NodeListOf<HTMLAnchorElement>;
  if (e.key === "ArrowDown") {
    e.preventDefault();
    if (listItems.length) activeKeyboardIndex = (activeKeyboardIndex + 1) % listItems.length;
    updateKeyboardSelection();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (listItems.length)
      activeKeyboardIndex = (activeKeyboardIndex - 1 + listItems.length) % listItems.length;
    updateKeyboardSelection();
  } else if (e.key === "Escape") {
    e.preventDefault();
    searchInput.value = "";
    activeSearchFilter = "all";
    performSearch();
    searchInput.blur();
  } else if (e.key === "Enter") {
    e.preventDefault();
    if (!listItems.length) return;
    const selectedId = (activeKeyboardIndex >= 0 ? listItems[activeKeyboardIndex] : listItems[0])
      ?.dataset.id;
    if (selectedId) {
      const nodes = await chrome.bookmarks.get(selectedId);
      if (nodes?.[0]) {
        if (nodes[0].url) {
          chrome.tabs.create({ url: nodes[0].url });
          searchInput.value = "";
          renderFolder(currentFolderId);
        } else {
          folderHistory.push({ id: nodes[0].id, title: nodes[0].title || "Folder" });
          renderFolder(nodes[0].id, true);
        }
      }
    }
  }
});

function updateKeyboardSelection() {
  bookmarksList.querySelectorAll(".list-item").forEach((el, i) => {
    el.classList.toggle("keyboard-selected", i === activeKeyboardIndex);
    if (i === activeKeyboardIndex) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
}

searchFilters.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest(".filter-chip") as HTMLButtonElement;
  if (btn) {
    activeSearchFilter = (btn.dataset.filter as any) || "all";
    performSearch();
  }
});

settingsBtn.addEventListener("click", () => chrome.runtime.openOptionsPage());
shortcutLinkBtn.addEventListener("click", () =>
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" }),
);

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === "local") {
    if (changes.beautabs_folder_customizations) {
      folderCustomizations = changes.beautabs_folder_customizations.newValue || {};
      renderFolder(currentFolderId);
    }
    if (changes.beautabs_settings) {
      const s = changes.beautabs_settings.newValue || {};
      if (s.enableSidebar === false) {
        window.close();
        return;
      }
      applySharedTheme(s);
      const newShowFavicons = s.sidebarShowFavicons !== false;
      const faviconChanged = newShowFavicons !== sidebarShowFavicons;
      sidebarShowFavicons = newShowFavicons;
      if (s.sidebarRootFolderId !== rootFolderId) {
        initializeSidebar();
      } else if (faviconChanged) {
        // Only re-render if a setting that affects bookmark display actually changed;
        // theme changes are applied above via CSS vars and need no DOM rebuild.
        renderFolder(currentFolderId);
      }
    }
  }
});

function triggerAddItem(mode: "bookmark" | "folder") {
  if (currentFolderId === "0") return;
  addMode = mode;
  dialogMode = "add";
  dialogTitle.textContent = mode === "bookmark" ? "Add Bookmark" : "Add Folder";
  dialogFolderName.textContent = folderHistory[folderHistory.length - 1]?.title || "Home";
  itemNameInput.value = "";
  itemNameInput.placeholder = mode === "bookmark" ? "Bookmark Name" : "Folder Name";
  urlFormGroup.style.display = mode === "bookmark" ? "flex" : "none";
  itemUrlInput.required = mode === "bookmark";
  itemUrlInput.value = "";
  if (mode === "bookmark") {
    chrome.tabs.query({ active: true, currentWindow: true }).then((tabs) => {
      if (tabs[0]) {
        itemNameInput.value = tabs[0].title || "";
        itemUrlInput.value = tabs[0].url || "";
      }
    });
  }
  addItemDialog.showModal();
  itemNameInput.focus();
}

addFolderBtn.addEventListener("click", () => triggerAddItem("folder"));
bgCtxAddFolder.addEventListener("click", () => triggerAddItem("folder"));
addBookmarkBtn.addEventListener("click", () => triggerAddItem("bookmark"));
bgCtxAddBookmark.addEventListener("click", () => triggerAddItem("bookmark"));
dialogCancelBtn.addEventListener("click", () => addItemDialog.close());

addItemForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = itemNameInput.value.trim();
  const url = itemUrlInput.value.trim();
  if (!name) return;
  if (dialogMode === "edit") {
    if (selectedNodeId)
      await chrome.bookmarks.update(selectedNodeId, {
        title: name,
        url: addMode === "folder" ? undefined : url,
      });
  } else {
    await chrome.bookmarks.create({
      parentId: currentFolderId,
      title: name,
      url: addMode === "folder" ? undefined : url,
    });
  }
  addItemDialog.close();
  renderFolder(currentFolderId);
});

const port = chrome.runtime.connect({ name: "sidepanel" });
port.onMessage.addListener((msg) => msg.action === "close_sidebar" && window.close());

function setupBookmarkListeners() {
  const refreshCurrentView = () => {
    const query = searchInput.value.trim();
    if (query) {
      performSearch();
    } else {
      renderFolder(currentFolderId, false);
    }
  };
  // Debounce so bulk operations (import, mass-delete) don't trigger a
  // separate expensive re-render for every individual bookmark change.
  const debouncedRefresh = debounce(refreshCurrentView, 100);

  chrome.bookmarks.onCreated.addListener(debouncedRefresh);
  chrome.bookmarks.onRemoved.addListener(debouncedRefresh);
  chrome.bookmarks.onChanged.addListener(debouncedRefresh);
  chrome.bookmarks.onMoved.addListener(debouncedRefresh);
  chrome.bookmarks.onChildrenReordered.addListener(debouncedRefresh);
}

document.addEventListener("DOMContentLoaded", () => {
  initializeSidebar();
  setupBookmarkListeners();
});
