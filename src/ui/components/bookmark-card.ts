import { getFaviconUrl, FOLDER_SVG, FALLBACK_PAGE_SVG, highlightText } from "../../ui-shared";
import type { FolderCustomization } from "../../storage";

export interface BookmarkCardOptions {
  item: chrome.bookmarks.BookmarkTreeNode;
  customization?: FolderCustomization;
  isSearchResult?: boolean;
  searchQuery?: string;
  variant?: "grid" | "list";
  showFavicons?: boolean;
  onContextMenu?: (e: MouseEvent, item: chrome.bookmarks.BookmarkTreeNode) => void;
  onDelete?: (item: chrome.bookmarks.BookmarkTreeNode) => void;
  onNavigate?: (item: chrome.bookmarks.BookmarkTreeNode) => void;
}

export function createBookmarkCard(options: BookmarkCardOptions): HTMLElement {
  const {
    item,
    customization,
    isSearchResult = false,
    searchQuery = "",
    variant = "grid",
    showFavicons = true,
    onContextMenu,
    onDelete,
    onNavigate,
  } = options;

  const isFolder = !item.url;
  const card = document.createElement(isFolder ? "div" : "a");

  if (variant === "grid") {
    card.className = "grid-item";
    if (isFolder) card.classList.add("folder");
  } else {
    card.className = "list-item";
    if (isFolder) card.classList.add("folder");
    (card as HTMLAnchorElement).href = item.url || "#";
    if (item.url) {
      (card as HTMLAnchorElement).target = "_blank";
      // Prevents the opened page from accessing window.opener (reverse tab-nabbing).
      (card as HTMLAnchorElement).rel = "noopener noreferrer";
    }
  }

  card.dataset.id = item.id;
  if (item.index !== undefined) card.dataset.index = item.index.toString();
  card.draggable = true;

  // Icon Container
  const iconContainer = document.createElement("div");
  iconContainer.className = variant === "grid" ? "item-icon-large" : "item-icon";
  if (isFolder) iconContainer.classList.add("folder");

  if (isFolder) {
    if (customization?.emoji) {
      iconContainer.textContent = customization.emoji;
      if (variant === "grid") iconContainer.style.fontSize = "1.8rem";
      else iconContainer.style.fontSize = "1.1rem";
    } else {
      iconContainer.innerHTML = FOLDER_SVG;
    }
    if (customization?.color && customization.color !== "default") {
      iconContainer.style.color = customization.color;
    }
  } else if (showFavicons && item.url) {
    const img = document.createElement("img");
    img.src = getFaviconUrl(item.url, variant === "grid" ? 64 : 32);
    img.alt = "";
    img.onerror = () => {
      iconContainer.innerHTML = FALLBACK_PAGE_SVG;
      if (variant === "list") iconContainer.classList.add("fallback");
    };
    iconContainer.appendChild(img);
  } else {
    iconContainer.innerHTML = FALLBACK_PAGE_SVG;
    if (variant === "list") iconContainer.classList.add("fallback");
  }

  // Name Label
  const nameLabel = document.createElement("div");
  nameLabel.className = variant === "grid" ? "item-name-label" : "item-title";
  const itemTitle = item.title || (item.url ? new URL(item.url).hostname : "Untitled");

  if (isSearchResult && searchQuery) {
    nameLabel.innerHTML = highlightText(itemTitle, searchQuery);
  } else {
    nameLabel.textContent = itemTitle;
  }

  card.appendChild(iconContainer);
  card.appendChild(nameLabel);

  if (variant === "grid") {
    // URL Label for Grid
    if (item.url) {
      const urlLabel = document.createElement("div");
      urlLabel.className = "item-url-label";
      try {
        urlLabel.textContent = new URL(item.url).hostname;
      } catch {
        urlLabel.textContent = item.url;
      }
      card.appendChild(urlLabel);
    }

    // More Button for Grid
    const moreBtn = document.createElement("button");
    moreBtn.className = "item-more-btn";
    moreBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>`;
    moreBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (onContextMenu) onContextMenu(e, item);
    });
    card.appendChild(moreBtn);
  } else {
    // Delete Button for List
    const deleteBtn = document.createElement("button");
    deleteBtn.className = "item-delete-btn";
    deleteBtn.title = "Delete";
    deleteBtn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>`;
    deleteBtn.draggable = false;
    deleteBtn.tabIndex = -1;
    deleteBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (onDelete) onDelete(item);
    });
    card.appendChild(deleteBtn);
  }

  // Events
  card.addEventListener("contextmenu", (e) => {
    if (onContextMenu) {
      e.preventDefault();
      onContextMenu(e as MouseEvent, item);
    }
  });

  if (isFolder && onNavigate) {
    card.addEventListener("click", (e) => {
      e.preventDefault();
      onNavigate(item);
    });
  }

  return card;
}
