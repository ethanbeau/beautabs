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
let rootFolderId = "0"; // Customizable Root folder ID
let currentFolderId = "0"; // Current folder ID
let searchOriginFolderId: string | null = null;
let searchOriginHistory: BreadcrumbItem[] = [];
let sidebarShowFavicons = true; // Flag to show website favicons
const folderHistory: BreadcrumbItem[] = [];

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

// Context menu elements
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

// Background context menu elements
const backgroundContextMenu = document.getElementById("background-context-menu") as HTMLDivElement;
const bgCtxAddBookmark = document.getElementById("bg-ctx-add-bookmark") as HTMLButtonElement;
const bgCtxAddFolder = document.getElementById("bg-ctx-add-folder") as HTMLButtonElement;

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

// Search chips
const searchFilters = document.getElementById("search-filters") as HTMLDivElement;

// State management variables for new features
let addMode: "bookmark" | "folder" = "bookmark";
let selectedNodeId: string | null = null;
let selectedNodeUrl: string | null = null;
let selectedNodeTitle: string = "";
let dialogMode: "add" | "edit" = "add";
let activeSearchFilter: "all" | "folders" | "bookmarks" | "recent" = "all";
let folderCustomizations: Record<string, FolderCustomization> = {};
let selectedEmoji: string = "📁";
let selectedColor: string = "default";
let activeKeyboardIndex: number = -1;

// Icons (SVG strings)
const FOLDER_SVG = `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>`;
const FALLBACK_PAGE_SVG = `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>`;
const EMPTY_SEARCH_SVG = `<svg viewBox="0 0 24 24" width="48" height="48"><path fill="currentColor" d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>`;
const TRASH_SVG = `<svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>`;

function openShortcutSettings() {
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
}

function openOptionsPage() {
  chrome.runtime.openOptionsPage();
}

/**
 * Generate secure Manifest V3 favicon URL for a webpage URL.
 */
function getFaviconUrl(pageUrl: string): string {
  try {
    const url = new URL(chrome.runtime.getURL("/_favicon/"));
    url.searchParams.append("pageUrl", pageUrl);
    url.searchParams.append("size", "32");
    return url.toString();
  } catch (error) {
    console.error("Error creating favicon URL:", error);
    return "";
  }
}

/**
 * Render folder contents based on folderId.
 */
async function renderFolder(folderId: string, fromSearch = false) {
  try {
    currentFolderId = folderId;
    searchInput.value = "";
    clearSearchBtn.style.display = "none";

    if (!fromSearch) {
      searchOriginFolderId = null;
      searchOriginHistory = [];
    }

    // Hide search filters when entering a folder
    searchFilters.style.display = "none";
    activeSearchFilter = "all";
    searchFilters.querySelectorAll(".filter-chip").forEach((chip) => {
      if (chip.getAttribute("data-filter") === "all") {
        chip.classList.add("active");
      } else {
        chip.classList.remove("active");
      }
    });

    // Disable add actions if in root read-only folder
    const isRoot = folderId === "0";
    if (addBookmarkBtn) addBookmarkBtn.disabled = isRoot;
    if (addFolderBtn) addFolderBtn.disabled = isRoot;

    const children = await chrome.bookmarks.getChildren(folderId);

    // Sort items by their index-based order to allow mixing folders and bookmarks
    const sortedChildren = [...children].sort((a, b) => {
      return (a.index ?? 0) - (b.index ?? 0);
    });

    displayItems(sortedChildren);
    updateBreadcrumbs();
  } catch (error) {
    console.error(`Error rendering folder ${folderId}:`, error);
    // If root or custom folder fails, fallback to root settings or main root
    if (folderId !== rootFolderId) {
      renderFolder(rootFolderId);
    } else if (folderId !== "0") {
      renderFolder("0");
    } else {
      showEmptyState("No bookmarks found.");
    }
  }
}

function escapeHtml(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function highlightText(text: string, query: string): string {
  if (!query) return escapeHtml(text);
  const escapedText = escapeHtml(text);
  const escapedQuery = escapeHtml(query);
  const escapedRegExQuery = escapedQuery.replace(/[-\\^$*+?.()|[\]{}]/g, "\\$&");
  const regex = new RegExp(`(${escapedRegExQuery})`, "gi");
  return escapedText.replace(regex, `<span class="search-highlight">$1</span>`);
}

/**
 * Render items to the DOM list container.
 */
function displayItems(items: chrome.bookmarks.BookmarkTreeNode[], isSearchResult = false) {
  bookmarksList.innerHTML = "";
  activeKeyboardIndex = -1;

  if (items.length === 0) {
    showEmptyState(isSearchResult ? "No matching bookmarks found." : "This folder is empty.");
    return;
  }

  const fragment = document.createDocumentFragment();

  items.forEach((item) => {
    // Top-level root items: bypass rendering if it's the root container and has no title
    if (item.id === "0") return;

    const element = document.createElement("a");
    element.className = "list-item";
    element.dataset.id = item.id;
    if (item.index !== undefined) {
      element.dataset.index = item.index.toString();
    }

    // Setup drag-and-drop source behavior
    element.draggable = true;
    element.addEventListener("dragstart", (e) => {
      if (e.dataTransfer && item.id) {
        e.dataTransfer.setData("text/plain", item.id);
        e.dataTransfer.effectAllowed = "move";
        document.body.classList.add("sidebar-dragging");
      }
    });
    element.addEventListener("dragend", () => {
      document.body.classList.remove("sidebar-dragging");
    });

    const iconSpan = document.createElement("span");
    iconSpan.className = "item-icon";

    const titleSpan = document.createElement("span");
    titleSpan.className = "item-title";

    const itemTitle = item.title || item.url || "Untitled";
    const query = searchInput.value.trim();
    if (isSearchResult && query) {
      titleSpan.innerHTML = highlightText(itemTitle, query);
    } else {
      titleSpan.textContent = itemTitle;
    }

    // Setup context menu event listener
    element.addEventListener("contextmenu", (e) => {
      if (e.shiftKey) return;
      e.preventDefault();
      showContextMenu(e, item);
    });

    // Sibling drag and drop reordering listeners
    element.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "move";
      }

      const isFolder = !item.url;
      const rect = element.getBoundingClientRect();
      const relativeY = e.clientY - rect.top;

      // Reset styles
      element.classList.remove("drop-target", "drag-over-top", "drag-over-bottom");

      if (isFolder) {
        // Folders support dropping INTO (center) or SORTING (top/bottom edges)
        if (relativeY < 8) {
          element.classList.add("drag-over-top");
        } else if (relativeY > rect.height - 8) {
          element.classList.add("drag-over-bottom");
        } else {
          element.classList.add("drop-target");
        }
      } else {
        // Files only support sibling sorting
        if (relativeY < rect.height / 2) {
          element.classList.add("drag-over-top");
        } else {
          element.classList.add("drag-over-bottom");
        }
      }
    });

    element.addEventListener("dragenter", (e) => {
      e.preventDefault();
    });

    element.addEventListener("dragleave", () => {
      element.classList.remove("drop-target", "drag-over-top", "drag-over-bottom");
    });

    element.addEventListener("drop", async (e) => {
      e.preventDefault();
      const isTop = element.classList.contains("drag-over-top");
      const isBottom = element.classList.contains("drag-over-bottom");
      const isInto = element.classList.contains("drop-target");
      element.classList.remove("drop-target", "drag-over-top", "drag-over-bottom");

      const draggedId = e.dataTransfer?.getData("text/plain");
      if (!draggedId || draggedId === item.id) return;

      try {
        if (isInto && !item.url) {
          // Drop inside folder
          await chrome.bookmarks.move(draggedId, { parentId: item.id });
        } else if (isTop || isBottom) {
          // Reorder sibling
          const targetNode = await chrome.bookmarks.get(item.id);
          if (targetNode && targetNode.length > 0) {
            const parentId = targetNode[0].parentId || currentFolderId;
            let targetIndex = targetNode[0].index ?? 0;
            if (isBottom) {
              targetIndex += 1;
            }

            await chrome.bookmarks.move(draggedId, {
              parentId: parentId,
              index: Math.max(0, targetIndex),
            });
          }
        }
        renderFolder(currentFolderId);
      } catch (error) {
        console.error("Error moving node in drag and drop drop handler:", error);
      }
    });

    if (!item.url) {
      // It's a folder
      element.href = "#";
      iconSpan.className += " folder";

      // Apply custom emoji or custom color if set
      const customization = folderCustomizations[item.id];
      if (customization) {
        if (customization.emoji) {
          iconSpan.textContent = customization.emoji;
          iconSpan.style.fontSize = "1.1rem";
        } else {
          iconSpan.innerHTML = FOLDER_SVG;
        }
        if (customization.color && customization.color !== "default") {
          iconSpan.style.color = customization.color;
        } else {
          iconSpan.style.color = "";
        }
      } else {
        iconSpan.innerHTML = FOLDER_SVG;
        iconSpan.style.color = "";
      }

      element.appendChild(iconSpan);
      element.appendChild(titleSpan);

      element.addEventListener("click", (e) => {
        e.preventDefault();
        // Go into folder
        folderHistory.push({ id: item.id, title: item.title || "Folder" });
        renderFolder(item.id, searchInput.value.trim().length > 0);
      });
    } else {
      // It's a bookmark file
      element.href = item.url;
      element.target = "_blank";

      if (sidebarShowFavicons) {
        const faviconImg = document.createElement("img");
        faviconImg.src = getFaviconUrl(item.url);
        faviconImg.alt = "";

        // Fallback if image fails to load
        faviconImg.addEventListener("error", () => {
          iconSpan.innerHTML = FALLBACK_PAGE_SVG;
          iconSpan.classList.add("fallback");
        });

        iconSpan.appendChild(faviconImg);
      } else {
        iconSpan.innerHTML = FALLBACK_PAGE_SVG;
        iconSpan.classList.add("fallback");
      }

      element.appendChild(iconSpan);
      element.appendChild(titleSpan);

      // Safe open tab handler
      element.addEventListener("click", (e) => {
        if (!e.ctrlKey && !e.metaKey && e.button !== 1) {
          e.preventDefault();
          chrome.tabs.create({ url: item.url });
        }
      });
    }

    // Add slide-in delete button
    const deleteBtn = document.createElement("button");
    deleteBtn.className = "item-delete-btn";
    deleteBtn.title = "Delete";
    deleteBtn.innerHTML = TRASH_SVG;
    deleteBtn.draggable = false;
    deleteBtn.tabIndex = -1;
    deleteBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      e.preventDefault();
      const confirmMsg = !item.url
        ? `Are you sure you want to delete folder "${item.title}"?`
        : `Are you sure you want to delete bookmark "${item.title}"?`;
      if (confirm(confirmMsg)) {
        try {
          if (!item.url) {
            await chrome.bookmarks.removeTree(item.id);
          } else {
            await chrome.bookmarks.remove(item.id);
          }
          renderFolder(currentFolderId);
        } catch (error) {
          console.error("Error deleting bookmark:", error);
        }
      }
    });
    element.appendChild(deleteBtn);

    fragment.appendChild(element);
  });

  bookmarksList.appendChild(fragment);
}

/**
 * Render Breadcrumbs navigation path.
 */
function updateBreadcrumbs() {
  breadcrumbsContainer.innerHTML = "";

  const fragment = document.createDocumentFragment();

  folderHistory.forEach((item, index) => {
    const isLast = index === folderHistory.length - 1;

    const span = document.createElement("span");
    span.className = `breadcrumb-item ${isLast ? "active" : ""}`;

    // Formatting with custom emoji if customized
    const customization = folderCustomizations[item.id];
    let displayTitle = item.title || "Home";
    if (customization && customization.emoji && item.id !== "0") {
      displayTitle = `${customization.emoji} ${displayTitle}`;
    }
    span.textContent = displayTitle;

    if (!isLast) {
      span.addEventListener("click", () => {
        // Pop history items back to this index
        folderHistory.splice(index + 1);
        renderFolder(item.id);
      });

      // Breadcrumb parent folder is drop target if it is not the read-only root folder
      if (item.id !== "0") {
        span.addEventListener("dragover", (e) => {
          e.preventDefault();
          if (e.dataTransfer) {
            e.dataTransfer.dropEffect = "move";
          }
          span.classList.add("drop-target");
        });

        span.addEventListener("dragenter", (e) => {
          e.preventDefault();
          span.classList.add("drop-target");
        });

        span.addEventListener("dragleave", () => {
          span.classList.remove("drop-target");
        });

        span.addEventListener("drop", async (e) => {
          e.preventDefault();
          span.classList.remove("drop-target");
          const draggedId = e.dataTransfer?.getData("text/plain");
          if (draggedId && draggedId !== item.id) {
            try {
              await chrome.bookmarks.move(draggedId, { parentId: item.id });
              renderFolder(currentFolderId);
            } catch (error) {
              console.error(
                `Error moving bookmark ${draggedId} to parent breadcrumb ${item.id}:`,
                error,
              );
            }
          }
        });
      }

      fragment.appendChild(span);

      const separator = document.createElement("span");
      separator.className = "breadcrumb-separator";
      separator.textContent = "/";
      fragment.appendChild(separator);
    } else {
      fragment.appendChild(span);
    }
  });

  breadcrumbsContainer.appendChild(fragment);

  // Auto-scroll breadcrumbs to the right
  setTimeout(() => {
    breadcrumbsContainer.scrollLeft = breadcrumbsContainer.scrollWidth;
  }, 50);
}

/**
 * Display an empty state placeholder.
 */
function showEmptyState(message: string) {
  bookmarksList.innerHTML = `
    <div class="empty-state">
      ${EMPTY_SEARCH_SVG}
      <p>${message}</p>
    </div>
  `;
}

/**
 * Perform search filtering.
 */
async function performSearch() {
  const query = searchInput.value.trim();

  // Capture search origin if starting a new search
  if (query && !searchOriginFolderId) {
    searchOriginFolderId = currentFolderId;
    searchOriginHistory = [...folderHistory];
  }

  // Toggle search filters display
  if (query || activeSearchFilter === "recent") {
    searchFilters.style.display = "flex";
    searchFilters.querySelectorAll(".filter-chip").forEach((chip) => {
      if (chip.getAttribute("data-filter") === activeSearchFilter) {
        chip.classList.add("active");
      } else {
        chip.classList.remove("active");
      }
    });
  } else {
    searchFilters.style.display = "none";
  }

  if (!query && activeSearchFilter !== "recent") {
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

  if (query) {
    clearSearchBtn.style.display = "block";
  } else {
    clearSearchBtn.style.display = "none";
  }

  try {
    let results: chrome.bookmarks.BookmarkTreeNode[] = [];
    if (activeSearchFilter === "recent") {
      const recentItems = await chrome.bookmarks.getRecent(40);
      if (query) {
        const qLower = query.toLowerCase();
        results = recentItems.filter(
          (item) =>
            (item.title && item.title.toLowerCase().includes(qLower)) ||
            (item.url && item.url.toLowerCase().includes(qLower)),
        );
      } else {
        results = recentItems;
      }
    } else {
      const searchResults = await chrome.bookmarks.search(query);
      if (activeSearchFilter === "folders") {
        results = searchResults.filter((item) => !item.url);
      } else if (activeSearchFilter === "bookmarks") {
        results = searchResults.filter((item) => !!item.url);
      } else {
        results = searchResults;
      }
    }

    // Render search results
    displayItems(results, true);

    // Render static search breadcrumbs path
    const displayQuery = query ? `"${query}"` : "Recent Bookmarks";
    breadcrumbsContainer.innerHTML = `
      <span class="breadcrumb-item" id="search-back-btn">Back</span>
      <span class="breadcrumb-separator">/</span>
      <span class="breadcrumb-item active">Search: ${displayQuery}</span>
    `;

    document.getElementById("search-back-btn")?.addEventListener("click", () => {
      searchInput.value = "";
      clearSearchBtn.style.display = "none";
      activeSearchFilter = "all";
      searchFilters.style.display = "none";
      searchFilters.querySelectorAll(".filter-chip").forEach((chip) => {
        if (chip.getAttribute("data-filter") === "all") {
          chip.classList.add("active");
        } else {
          chip.classList.remove("active");
        }
      });
      renderFolder(currentFolderId);
    });
  } catch (error) {
    console.error("Error searching bookmarks:", error);
    showEmptyState("Search failed.");
  }
}

async function initializeSidebar() {
  try {
    // Load settings and customizations from storage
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

    // Apply theme dynamic configurations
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

    // Populate folder history
    folderHistory.length = 0; // Clear it
    if (rootFolderId === "0") {
      folderHistory.push({ id: "0", title: "Home" });
      renderFolder("0");
    } else {
      // Query the actual title of the custom root folder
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

    // Auto-focus search bar when sidebar opens
    if (settings.sidebarSearchAutoFocus !== false) {
      setTimeout(() => {
        searchInput.focus();
      }, 100);
    }
  } catch (error) {
    console.error("Failed to initialize sidepanel:", error);
    folderHistory.length = 0;
    folderHistory.push({ id: "0", title: "Home" });
    renderFolder("0");
  }
}

// Custom Context Menu Show and Hide logic
function showContextMenu(e: MouseEvent, item: chrome.bookmarks.BookmarkTreeNode) {
  selectedNodeId = item.id;
  selectedNodeUrl = item.url || null;
  selectedNodeTitle = item.title || "";

  customContextMenu.style.display = "block";

  // Prevent menu overflow
  const menuWidth = 160;
  const menuHeight = 220;
  let x = e.clientX;
  let y = e.clientY;

  if (x + menuWidth > window.innerWidth) {
    x = window.innerWidth - menuWidth - 8;
  }
  if (y + menuHeight > window.innerHeight) {
    y = window.innerHeight - menuHeight - 8;
  }

  customContextMenu.style.left = `${x}px`;
  customContextMenu.style.top = `${y}px`;

  // Toggle Context Options based on Bookmark vs Folder
  if (item.url) {
    ctxOpenNewTab.style.display = "block";
    ctxOpenIncognito.style.display = "block";
    ctxOpenProfile.style.display = "block";
    ctxCopyUrl.style.display = "block";
    ctxCopyMarkdown.style.display = "block";
    ctxCustomizeFolder.style.display = "none";
    ctxSep1.style.display = "block";
  } else {
    ctxOpenNewTab.style.display = "none";
    ctxOpenIncognito.style.display = "none";
    ctxOpenProfile.style.display = "none";
    ctxCopyUrl.style.display = "none";
    ctxCopyMarkdown.style.display = "none";
    ctxCustomizeFolder.style.display = "block";
    ctxSep1.style.display = "none";
  }
}

function hideContextMenu() {
  customContextMenu.style.display = "none";
}

function hideBackgroundContextMenu() {
  backgroundContextMenu.style.display = "none";
}

function showBackgroundContextMenu(e: MouseEvent) {
  const isRoot = currentFolderId === "0";
  bgCtxAddBookmark.disabled = isRoot;
  bgCtxAddFolder.disabled = isRoot;
  if (isRoot) {
    bgCtxAddBookmark.classList.add("disabled");
    bgCtxAddFolder.classList.add("disabled");
  } else {
    bgCtxAddBookmark.classList.remove("disabled");
    bgCtxAddFolder.classList.remove("disabled");
  }

  backgroundContextMenu.style.display = "block";

  // Prevent menu overflow
  const menuWidth = 160;
  const menuHeight = 100;
  let x = e.clientX;
  let y = e.clientY;

  if (x + menuWidth > window.innerWidth) {
    x = window.innerWidth - menuWidth - 8;
  }
  if (y + menuHeight > window.innerHeight) {
    y = window.innerHeight - menuHeight - 8;
  }

  backgroundContextMenu.style.left = `${x}px`;
  backgroundContextMenu.style.top = `${y}px`;
}

document.addEventListener("click", () => {
  hideContextMenu();
  hideBackgroundContextMenu();
});

document.addEventListener("contextmenu", (e) => {
  if (e.shiftKey) return;

  const target = e.target as HTMLElement;
  const listItem = target.closest(".list-item");
  const inListContainer = target.closest(".list-container");

  if (listItem) {
    hideBackgroundContextMenu();
    return;
  }

  if (inListContainer) {
    e.preventDefault();
    hideContextMenu();
    showBackgroundContextMenu(e);
  } else {
    hideContextMenu();
    hideBackgroundContextMenu();
  }
});

// Context Menu actions listeners
ctxOpenNewTab.addEventListener("click", () => {
  if (selectedNodeUrl) {
    chrome.tabs.create({ url: selectedNodeUrl });
  }
});

ctxOpenIncognito.addEventListener("click", () => {
  if (selectedNodeUrl) {
    chrome.windows.create({ url: selectedNodeUrl, incognito: true });
  }
});

ctxCopyUrl.addEventListener("click", () => {
  if (selectedNodeUrl) {
    navigator.clipboard.writeText(selectedNodeUrl);
  }
});

ctxCopyMarkdown.addEventListener("click", () => {
  if (selectedNodeUrl) {
    const md = `[${selectedNodeTitle}](${selectedNodeUrl})`;
    navigator.clipboard.writeText(md);
  }
});

ctxDeleteItem.addEventListener("click", async () => {
  if (!selectedNodeId) return;
  const confirmMsg = selectedNodeUrl
    ? `Are you sure you want to delete bookmark "${selectedNodeTitle}"?`
    : `Are you sure you want to delete folder "${selectedNodeTitle}"?`;
  if (confirm(confirmMsg)) {
    try {
      if (!selectedNodeUrl) {
        await chrome.bookmarks.removeTree(selectedNodeId);
      } else {
        await chrome.bookmarks.remove(selectedNodeId);
      }
      renderFolder(currentFolderId);
    } catch (error) {
      console.error("Error deleting bookmark in context menu:", error);
    }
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

  if (selectedNodeUrl) {
    urlFormGroup.style.display = "flex";
    itemUrlInput.required = true;
    itemUrlInput.value = selectedNodeUrl;
  } else {
    urlFormGroup.style.display = "none";
    itemUrlInput.required = false;
    itemUrlInput.value = "";
  }

  addItemDialog.showModal();
  itemNameInput.focus();
});

// Customize folder listeners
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
  emojiGrid.querySelectorAll(".emoji-btn").forEach((btn) => {
    const b = btn as HTMLButtonElement;
    if (b.dataset.emoji === selectedEmoji) {
      b.classList.add("active");
    } else {
      b.classList.remove("active");
    }
  });

  colorDotGrid.querySelectorAll(".color-dot-btn").forEach((btn) => {
    const b = btn as HTMLButtonElement;
    if (b.dataset.color === selectedColor) {
      b.classList.add("active");
    } else {
      b.classList.remove("active");
    }
  });
}

customizeFolderCancelBtn.addEventListener("click", () => {
  customizeFolderDialog.close();
});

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
    await saveFolderCustomization(selectedNodeId, {
      emoji: selectedEmoji,
      color: selectedColor,
    });
    folderCustomizations = await getFolderCustomizations();
    customizeFolderDialog.close();
    renderFolder(currentFolderId);
  }
});

customizeFolderDialog.addEventListener("click", (e) => {
  const rect = customizeFolderDialog.getBoundingClientRect();
  const isInDialog =
    rect.top <= e.clientY &&
    e.clientY <= rect.top + rect.height &&
    rect.left <= e.clientX &&
    e.clientX <= rect.left + rect.width;
  if (!isInDialog) {
    customizeFolderDialog.close();
  }
});

// Event Listeners
searchInput.addEventListener("input", performSearch);

function updateKeyboardSelection() {
  const items = bookmarksList.querySelectorAll(".list-item") as NodeListOf<HTMLAnchorElement>;
  items.forEach((item, index) => {
    if (index === activeKeyboardIndex) {
      item.classList.add("keyboard-selected");
      item.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else {
      item.classList.remove("keyboard-selected");
    }
  });
}

searchInput.addEventListener("keydown", async (e) => {
  const listItems = bookmarksList.querySelectorAll(".list-item") as NodeListOf<HTMLAnchorElement>;

  if (e.key === "ArrowDown") {
    e.preventDefault();
    if (listItems.length === 0) return;
    activeKeyboardIndex = (activeKeyboardIndex + 1) % listItems.length;
    updateKeyboardSelection();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (listItems.length === 0) return;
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
    if (listItems.length === 0) return;

    if (activeKeyboardIndex >= 0 && activeKeyboardIndex < listItems.length) {
      const selectedEl = listItems[activeKeyboardIndex];
      const selectedId = selectedEl.dataset.id;
      if (selectedId) {
        try {
          const nodes = await chrome.bookmarks.get(selectedId);
          if (nodes && nodes[0]) {
            const item = nodes[0];
            if (item.url) {
              chrome.tabs.create({ url: item.url });
              searchInput.value = "";
              clearSearchBtn.style.display = "none";
              renderFolder(currentFolderId);
            } else {
              folderHistory.push({ id: item.id, title: item.title || "Folder" });
              renderFolder(item.id, true);
            }
          }
        } catch (error) {
          console.error("Error opening keyboard selected item:", error);
        }
      }
    } else {
      const query = searchInput.value.trim();
      if (query) {
        try {
          let results: chrome.bookmarks.BookmarkTreeNode[] = [];
          if (activeSearchFilter === "recent") {
            results = await chrome.bookmarks.getRecent(40);
          } else {
            results = await chrome.bookmarks.search(query);
          }

          if (results.length > 0) {
            const firstItem = results[0];
            if (firstItem.url) {
              chrome.tabs.create({ url: firstItem.url });
              searchInput.value = "";
              clearSearchBtn.style.display = "none";
              renderFolder(currentFolderId);
            } else {
              folderHistory.push({ id: firstItem.id, title: firstItem.title || "Folder" });
              renderFolder(firstItem.id, true);
            }
          }
        } catch (error) {
          console.error("Error opening first result on Enter fallback:", error);
        }
      }
    }
  }
});

clearSearchBtn.addEventListener("click", () => {
  searchInput.value = "";
  activeSearchFilter = "all";
  performSearch();
  searchInput.focus();
});

// Search filter chips clicks
searchFilters.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest(".filter-chip") as HTMLButtonElement;
  if (btn) {
    searchFilters
      .querySelectorAll(".filter-chip")
      .forEach((chip) => chip.classList.remove("active"));
    btn.classList.add("active");
    activeSearchFilter = (btn.dataset.filter as any) || "all";
    performSearch();
  }
});

settingsBtn.addEventListener("click", openOptionsPage);
shortcutLinkBtn.addEventListener("click", openShortcutSettings);

// Storage listener to refresh sidebar when settings are updated or close if disabled
chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName === "local") {
    if (changes.tabstasis_folder_customizations) {
      folderCustomizations = changes.tabstasis_folder_customizations.newValue || {};
      renderFolder(currentFolderId);
    }
    if (changes.tabstasis_settings) {
      const settings = changes.tabstasis_settings.newValue || {};
      if (settings.enableSidebar === false) {
        window.close();
        return;
      }
      // Apply updated theme colors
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

      sidebarShowFavicons = settings.sidebarShowFavicons !== false;

      const newRootId = settings.sidebarRootFolderId || "0";
      if (newRootId !== rootFolderId) {
        initializeSidebar();
      } else {
        renderFolder(currentFolderId);
      }
    }
  }
});

// Shared Bookmark and Folder creation triggers
function triggerAddFolder() {
  if (currentFolderId === "0") return;
  dialogMode = "add";
  addMode = "folder";
  dialogTitle.textContent = "Add Folder";

  const parentFolderTitle = folderHistory[folderHistory.length - 1]?.title || "Home";
  dialogFolderName.textContent = parentFolderTitle;

  itemNameInput.value = "";
  itemNameInput.placeholder = "Folder Name";

  urlFormGroup.style.display = "none";
  itemUrlInput.required = false;
  itemUrlInput.value = "";

  addItemDialog.showModal();
  itemNameInput.focus();
}

async function triggerAddBookmark() {
  if (currentFolderId === "0") return;
  dialogMode = "add";
  addMode = "bookmark";
  dialogTitle.textContent = "Add Bookmark";

  const parentFolderTitle = folderHistory[folderHistory.length - 1]?.title || "Home";
  dialogFolderName.textContent = parentFolderTitle;

  itemNameInput.value = "";
  itemNameInput.placeholder = "Bookmark Name";

  urlFormGroup.style.display = "flex";
  itemUrlInput.required = true;
  itemUrlInput.value = "";

  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs && tabs[0]) {
      itemNameInput.value = tabs[0].title || "";
      itemUrlInput.value = tabs[0].url || "";
    }
  } catch (err) {
    console.error("Error querying active tab for bookmark details:", err);
  }

  addItemDialog.showModal();
  itemNameInput.focus();
}

// Add Folder modal opening trigger
addFolderBtn.addEventListener("click", triggerAddFolder);
bgCtxAddFolder.addEventListener("click", triggerAddFolder);

// Add Bookmark modal opening trigger
addBookmarkBtn.addEventListener("click", triggerAddBookmark);
bgCtxAddBookmark.addEventListener("click", triggerAddBookmark);

// Cancel Dialog trigger
dialogCancelBtn.addEventListener("click", () => {
  addItemDialog.close();
});

// Close dialog when clicking on the backdrop (outside dialog bounds)
addItemDialog.addEventListener("click", (e) => {
  const rect = addItemDialog.getBoundingClientRect();
  const isInDialog =
    rect.top <= e.clientY &&
    e.clientY <= rect.top + rect.height &&
    rect.left <= e.clientX &&
    e.clientX <= rect.left + rect.width;
  if (!isInDialog) {
    addItemDialog.close();
  }
});

// Form Submission handler (Add & Edit bookmarks or folders)
addItemForm.addEventListener("submit", async (e) => {
  e.preventDefault();

  const name = itemNameInput.value.trim();
  const url = itemUrlInput.value.trim();

  if (!name) return;

  try {
    if (dialogMode === "edit") {
      if (selectedNodeId) {
        await chrome.bookmarks.update(selectedNodeId, {
          title: name,
          url: addMode === "folder" ? undefined : url,
        });
      }
    } else {
      if (addMode === "folder") {
        await chrome.bookmarks.create({
          parentId: currentFolderId,
          title: name,
        });
      } else {
        await chrome.bookmarks.create({
          parentId: currentFolderId,
          title: name,
          url: url,
        });
      }
    }

    addItemDialog.close();
    renderFolder(currentFolderId);
  } catch (error) {
    console.error("Error creating/editing bookmark or folder:", error);
  }
});

// Connect port to background worker to track open state and handle toggling close command
const port = chrome.runtime.connect({ name: "sidepanel" });
port.onMessage.addListener((message) => {
  if (message.action === "close_sidebar") {
    window.close();
  }
});

// Initial rendering sequence
document.addEventListener("DOMContentLoaded", () => {
  initializeSidebar();
});
