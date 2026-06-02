import {
  getFolderCustomizations,
  saveFolderCustomization,
  removeFolderCustomization,
} from "../storage";
import {
  FOLDER_SVG,
  FALLBACK_PAGE_SVG,
  EMPTY_SEARCH_SVG,
  TRASH_SVG,
  getFaviconUrl,
  debounce,
  highlightText,
  renderSharedBreadcrumbs,
  applySharedTheme,
  searchBookmarks,
  type BreadcrumbItem,
} from "../ui-shared";

import { type FolderCustomization } from "../storage";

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

const customContextMenu = document.getElementById("custom-context-menu") as HTMLDivElement;
const ctxOpenNewTab = document.getElementById("ctx-open-new-tab") as HTMLButtonElement;
const ctxOpenIncognito = document.getElementById("ctx-open-incognito") as HTMLButtonElement;
const ctxOpenProfile = document.getElementById("ctx-open-profile") as HTMLButtonElement;
const ctxCopyUrl = document.getElementById("ctx-copy-url") as HTMLButtonElement;
const ctxCopyMarkdown = document.getElementById("ctx-copy-markdown") as HTMLButtonElement;
const ctxEditItem = document.getElementById("ctx-edit-item") as HTMLButtonElement;
const ctxCustomizeFolder = document.getElementById("ctx-customize-folder") as HTMLButtonElement;
const ctxDeleteItem = document.getElementById("ctx-delete-item") as HTMLButtonElement;
const ctxSep1 = document.getElementById("ctx-sep-1") as HTMLDivElement;

const backgroundContextMenu = document.getElementById("background-context-menu") as HTMLDivElement;
const bgCtxAddBookmark = document.getElementById("bg-ctx-add-bookmark") as HTMLButtonElement;
const bgCtxAddFolder = document.getElementById("bg-ctx-add-folder") as HTMLButtonElement;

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

let addMode: "bookmark" | "folder" = "bookmark";
let selectedNodeId: string | null = null;
let selectedNodeUrl: string | null = null;
let selectedNodeTitle: string = "";
let dialogMode: "add" | "edit" = "add";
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
    const element = document.createElement("a");
    element.className = "list-item";
    element.dataset.id = item.id;
    if (item.index !== undefined) element.dataset.index = item.index.toString();
    element.draggable = true;
    const iconSpan = document.createElement("span");
    iconSpan.className = "item-icon";
    const titleSpan = document.createElement("span");
    titleSpan.className = "item-title";
    const itemTitle = item.title || item.url || "Untitled";
    const query = searchInput.value.trim();
    if (isSearchResult && query) titleSpan.innerHTML = highlightText(itemTitle, query);
    else titleSpan.textContent = itemTitle;
    if (!item.url) {
      element.href = "#";
      element.classList.add("folder");
      iconSpan.classList.add("folder");
      const customization = folderCustomizations[item.id];
      if (customization) {
        if (customization.emoji) {
          iconSpan.textContent = customization.emoji;
          iconSpan.style.fontSize = "1.1rem";
        } else iconSpan.innerHTML = FOLDER_SVG;
        if (customization.color && customization.color !== "default")
          iconSpan.style.color = customization.color;
        else iconSpan.style.color = "";
      } else {
        iconSpan.innerHTML = FOLDER_SVG;
        iconSpan.style.color = "";
      }
    } else {
      element.href = item.url;
      element.target = "_blank";
      if (sidebarShowFavicons) {
        const faviconImg = document.createElement("img");
        faviconImg.src = getFaviconUrl(item.url);
        faviconImg.alt = "";
        faviconImg.addEventListener("error", () => {
          iconSpan.innerHTML = FALLBACK_PAGE_SVG;
          iconSpan.classList.add("fallback");
        });
        iconSpan.appendChild(faviconImg);
      } else {
        iconSpan.innerHTML = FALLBACK_PAGE_SVG;
        iconSpan.classList.add("fallback");
      }
    }
    element.appendChild(iconSpan);
    element.appendChild(titleSpan);
    const deleteBtn = document.createElement("button");
    deleteBtn.className = "item-delete-btn";
    deleteBtn.title = "Delete";
    deleteBtn.innerHTML = TRASH_SVG;
    deleteBtn.draggable = false;
    deleteBtn.tabIndex = -1;
    element.appendChild(deleteBtn);
    fragment.appendChild(element);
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
      "tabstasis_settings",
      "tabstasis_folder_customizations",
    ]);
    const settings = result.tabstasis_settings || {};
    if (settings.enableSidebar === false) {
      window.close();
      return;
    }
    rootFolderId = settings.sidebarRootFolderId || "0";
    sidebarShowFavicons = settings.sidebarShowFavicons !== false;
    folderCustomizations = result.tabstasis_folder_customizations || {};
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

function showContextMenu(e: MouseEvent, item: chrome.bookmarks.BookmarkTreeNode) {
  selectedNodeId = item.id;
  selectedNodeUrl = item.url || null;
  selectedNodeTitle = item.title || "";
  customContextMenu.style.display = "block";
  const menuWidth = 160;
  const menuHeight = 220;
  let x = Math.min(e.clientX, window.innerWidth - menuWidth - 8);
  let y = Math.min(e.clientY, window.innerHeight - menuHeight - 8);
  customContextMenu.style.left = `${x}px`;
  customContextMenu.style.top = `${y}px`;
  const isBookmark = !!item.url;
  ctxOpenNewTab.style.display = isBookmark ? "block" : "none";
  ctxOpenIncognito.style.display = isBookmark ? "block" : "none";
  ctxOpenProfile.style.display = isBookmark ? "block" : "none";
  ctxCopyUrl.style.display = isBookmark ? "block" : "none";
  ctxCopyMarkdown.style.display = isBookmark ? "block" : "none";
  ctxCustomizeFolder.style.display = isBookmark ? "none" : "block";
  ctxSep1.style.display = isBookmark ? "block" : "none";
}

function hideContextMenus() {
  customContextMenu.style.display = "none";
  backgroundContextMenu.style.display = "none";
}

function showBackgroundContextMenu(e: MouseEvent) {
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

bookmarksList.addEventListener("click", async (e) => {
  const target = e.target as HTMLElement;
  const deleteBtn = target.closest(".item-delete-btn");
  const listItem = target.closest(".list-item") as HTMLAnchorElement;
  if (deleteBtn && listItem && listItem.dataset.id) {
    e.stopPropagation();
    e.preventDefault();
    try {
      const nodes = await chrome.bookmarks.get(listItem.dataset.id);
      const item = nodes[0];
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
    return;
  }
  if (listItem && listItem.dataset.id) {
    const nodes = await chrome.bookmarks.get(listItem.dataset.id);
    const item = nodes[0];
    if (!item) return;
    if (!item.url) {
      e.preventDefault();
      folderHistory.push({ id: item.id, title: item.title || "Folder" });
      renderFolder(item.id, searchInput.value.trim().length > 0);
    } else if (!e.ctrlKey && !e.metaKey && e.button !== 1) {
      e.preventDefault();
      chrome.tabs.create({ url: item.url });
    }
  }
});

bookmarksList.addEventListener("contextmenu", (e) => {
  const listItem = (e.target as HTMLElement).closest(".list-item") as HTMLAnchorElement;
  if (listItem && !e.shiftKey) {
    e.preventDefault();
    if (listItem.dataset.id)
      chrome.bookmarks
        .get(listItem.dataset.id)
        .then((nodes) => nodes[0] && showContextMenu(e, nodes[0]));
  }
});

bookmarksList.addEventListener("dragstart", (e) => {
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

document.addEventListener("click", hideContextMenus);
document.addEventListener("contextmenu", (e) => {
  if (e.shiftKey) return;
  const target = e.target as HTMLElement;
  if (target.closest(".list-item")) return;
  if (target.closest(".list-container")) {
    e.preventDefault();
    hideContextMenus();
    showBackgroundContextMenu(e);
  } else hideContextMenus();
});

ctxOpenNewTab.addEventListener(
  "click",
  () => selectedNodeUrl && chrome.tabs.create({ url: selectedNodeUrl }),
);
ctxOpenIncognito.addEventListener(
  "click",
  () => selectedNodeUrl && chrome.windows.create({ url: selectedNodeUrl, incognito: true }),
);
ctxCopyUrl.addEventListener(
  "click",
  () => selectedNodeUrl && navigator.clipboard.writeText(selectedNodeUrl),
);
ctxCopyMarkdown.addEventListener(
  "click",
  () =>
    selectedNodeUrl && navigator.clipboard.writeText(`[${selectedNodeTitle}](${selectedNodeUrl})`),
);

ctxDeleteItem.addEventListener("click", async () => {
  if (!selectedNodeId) return;
  if (confirm(`Are you sure you want to delete "${selectedNodeTitle}"?`)) {
    if (!selectedNodeUrl) await chrome.bookmarks.removeTree(selectedNodeId);
    else await chrome.bookmarks.remove(selectedNodeId);
    renderFolder(currentFolderId);
  }
});

ctxEditItem.addEventListener("click", () => {
  if (!selectedNodeId) return;
  dialogMode = "edit";
  addMode = selectedNodeUrl ? "bookmark" : "folder";
  dialogTitle.textContent = selectedNodeUrl ? "Edit Bookmark" : "Edit Folder";
  dialogFolderName.textContent = folderHistory[folderHistory.length - 1]?.title || "Home";
  itemNameInput.value = selectedNodeTitle;
  itemNameInput.placeholder = selectedNodeUrl ? "Bookmark Name" : "Folder Name";
  urlFormGroup.style.display = selectedNodeUrl ? "flex" : "none";
  itemUrlInput.required = !!selectedNodeUrl;
  itemUrlInput.value = selectedNodeUrl || "";
  addItemDialog.showModal();
  itemNameInput.focus();
});

ctxCustomizeFolder.addEventListener("click", () => {
  if (!selectedNodeId) return;
  customizeFolderNameNode.textContent = selectedNodeTitle;
  const custom = folderCustomizations[selectedNodeId] || {};
  selectedEmoji = custom.emoji || "📁";
  selectedColor = custom.color || "default";
  updateCustomizeGridHighlights();
  customizeFolderDialog.showModal();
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
    if (changes.tabstasis_folder_customizations) {
      folderCustomizations = changes.tabstasis_folder_customizations.newValue || {};
      renderFolder(currentFolderId);
    }
    if (changes.tabstasis_settings) {
      const s = changes.tabstasis_settings.newValue || {};
      if (s.enableSidebar === false) {
        window.close();
        return;
      }
      applySharedTheme(s);
      sidebarShowFavicons = s.sidebarShowFavicons !== false;
      if (s.sidebarRootFolderId !== rootFolderId) initializeSidebar();
      else renderFolder(currentFolderId);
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
document.addEventListener("DOMContentLoaded", initializeSidebar);
