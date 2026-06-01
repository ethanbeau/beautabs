import { applyTheme } from "../theme";

interface BreadcrumbItem {
  id: string;
  title: string;
}

// State management
let rootFolderId = "0"; // Customizable Root folder ID
let currentFolderId = "0"; // Current folder ID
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

// Addition state
let addMode: "bookmark" | "folder" = "bookmark";

// Icons (SVG strings)
const FOLDER_SVG = `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>`;
const FALLBACK_PAGE_SVG = `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>`;
const ARROW_SVG = `<svg viewBox="0 0 24 24" width="14" height="14"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>`;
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
async function renderFolder(folderId: string) {
  try {
    currentFolderId = folderId;
    searchInput.value = "";
    clearSearchBtn.style.display = "none";

    // Disable add actions if in root read-only folder
    const isRoot = folderId === "0";
    if (addBookmarkBtn) addBookmarkBtn.disabled = isRoot;
    if (addFolderBtn) addFolderBtn.disabled = isRoot;

    const children = await chrome.bookmarks.getChildren(folderId);

    // Sort items: folders first, then files
    const sortedChildren = [...children].sort((a, b) => {
      const aIsFolder = !a.url;
      const bIsFolder = !b.url;
      if (aIsFolder && !bIsFolder) return -1;
      if (!aIsFolder && bIsFolder) return 1;
      return (a.title || "").localeCompare(b.title || "");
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

/**
 * Render items to the DOM list container.
 */
function displayItems(items: chrome.bookmarks.BookmarkTreeNode[], isSearchResult = false) {
  bookmarksList.innerHTML = "";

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
    titleSpan.textContent = item.title || item.url || "Untitled";

    if (!item.url) {
      // It's a folder
      element.href = "#";
      iconSpan.className += " folder";
      iconSpan.innerHTML = FOLDER_SVG;

      const arrowSpan = document.createElement("span");
      arrowSpan.className = "item-arrow";
      arrowSpan.innerHTML = ARROW_SVG;

      element.appendChild(iconSpan);
      element.appendChild(titleSpan);
      element.appendChild(arrowSpan);

      element.addEventListener("click", (e) => {
        e.preventDefault();
        // Go into folder
        folderHistory.push({ id: item.id, title: item.title || "Folder" });
        renderFolder(item.id);
      });

      // Make folders act as drop targets
      element.addEventListener("dragover", (e) => {
        e.preventDefault();
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = "move";
        }
        element.classList.add("drop-target");
      });

      element.addEventListener("dragenter", (e) => {
        e.preventDefault();
        element.classList.add("drop-target");
      });

      element.addEventListener("dragleave", () => {
        element.classList.remove("drop-target");
      });

      element.addEventListener("drop", async (e) => {
        e.preventDefault();
        element.classList.remove("drop-target");
        const draggedId = e.dataTransfer?.getData("text/plain");
        if (draggedId && draggedId !== item.id) {
          try {
            await chrome.bookmarks.move(draggedId, { parentId: item.id });
            renderFolder(currentFolderId);
          } catch (error) {
            console.error(`Error moving bookmark ${draggedId} to folder ${item.id}:`, error);
          }
        }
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
        // Standard link left-click handles itself if target="_blank" is used,
        // but explicit chrome.tabs.create guarantees bypassing popup blockers/restraints.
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
    span.textContent = item.title || "Home";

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

  if (!query) {
    clearSearchBtn.style.display = "none";
    renderFolder(currentFolderId);
    return;
  }

  clearSearchBtn.style.display = "block";

  try {
    const results = await chrome.bookmarks.search(query);
    // Render search results directly
    displayItems(results, true);

    // Render static search breadcrumbs path
    breadcrumbsContainer.innerHTML = `
      <span class="breadcrumb-item" id="search-back-btn">Back</span>
      <span class="breadcrumb-separator">/</span>
      <span class="breadcrumb-item active">Search: "${query}"</span>
    `;

    document.getElementById("search-back-btn")?.addEventListener("click", () => {
      searchInput.value = "";
      clearSearchBtn.style.display = "none";
      renderFolder(currentFolderId);
    });
  } catch (error) {
    console.error("Error searching bookmarks:", error);
    showEmptyState("Search failed.");
  }
}

async function initializeSidebar() {
  try {
    // Load settings from storage and verify if sidebar is enabled
    const result = await chrome.storage.local.get("tabstasis_settings");
    const settings = result.tabstasis_settings || {};
    if (settings.enableSidebar === false) {
      window.close();
      return;
    }
    rootFolderId = settings.sidebarRootFolderId || "0";
    sidebarShowFavicons = settings.sidebarShowFavicons !== false;

    // Apply theme dynamic configurations
    applyTheme({
      themeAccent: settings.themeAccent,
      themeBgLight: settings.themeBgLight,
      themeBgDark: settings.themeBgDark,
      themeMode: settings.themeMode,
      themeFontSize: settings.themeFontSize,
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

// Connect port to background worker to track open state and handle toggling close command
const port = chrome.runtime.connect({ name: "sidepanel" });
port.onMessage.addListener((message) => {
  if (message.action === "close_sidebar") {
    window.close();
  }
});

// Event Listeners
searchInput.addEventListener("input", performSearch);

searchInput.addEventListener("keydown", async (e) => {
  if (e.key === "Enter") {
    const query = searchInput.value.trim();
    if (query) {
      try {
        const results = await chrome.bookmarks.search(query);
        const firstBookmark = results.find((item) => item.url);
        if (firstBookmark && firstBookmark.url) {
          chrome.tabs.create({ url: firstBookmark.url });
          searchInput.value = "";
          clearSearchBtn.style.display = "none";
          renderFolder(currentFolderId);
        }
      } catch (error) {
        console.error("Error opening bookmark on Enter:", error);
      }
    }
  }
});

clearSearchBtn.addEventListener("click", () => {
  searchInput.value = "";
  clearSearchBtn.style.display = "none";
  renderFolder(currentFolderId);
  searchInput.focus();
});

settingsBtn.addEventListener("click", openOptionsPage);
shortcutLinkBtn.addEventListener("click", openShortcutSettings);

// Storage listener to refresh sidebar when settings are updated or close if disabled
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.tabstasis_settings) {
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
    });

    sidebarShowFavicons = settings.sidebarShowFavicons !== false;

    const newRootId = settings.sidebarRootFolderId || "0";
    if (newRootId !== rootFolderId) {
      initializeSidebar();
    } else {
      renderFolder(currentFolderId);
    }
  }
});

// Add Folder modal opening trigger
addFolderBtn.addEventListener("click", () => {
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
});

// Add Bookmark modal opening trigger
addBookmarkBtn.addEventListener("click", async () => {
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
});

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

// Form Submission handler
addItemForm.addEventListener("submit", async (e) => {
  e.preventDefault();

  const name = itemNameInput.value.trim();
  const url = itemUrlInput.value.trim();

  if (!name) return;

  try {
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

    addItemDialog.close();
    renderFolder(currentFolderId);
  } catch (error) {
    console.error("Error creating bookmark/folder:", error);
  }
});

// Initial rendering sequence
document.addEventListener("DOMContentLoaded", () => {
  initializeSidebar();
});
