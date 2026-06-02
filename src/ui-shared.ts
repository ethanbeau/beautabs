import { applyTheme, type ThemeSettings } from "./theme";

export const FOLDER_SVG = `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg>`;
export const FALLBACK_PAGE_SVG = `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>`;
export const EMPTY_SEARCH_SVG = `<svg viewBox="0 0 24 24" width="48" height="48"><path fill="currentColor" d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>`;
export const TRASH_SVG = `<svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>`;
export const MORE_SVG = `<svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>`;

export interface FolderCustomization {
  emoji?: string;
  color?: string;
}

/**
 * Generate secure Manifest V3 favicon URL for a webpage URL.
 */
export function getFaviconUrl(pageUrl: string, size: number = 32): string {
  try {
    const url = new URL(chrome.runtime.getURL("/_favicon/"));
    url.searchParams.append("pageUrl", pageUrl);
    url.searchParams.append("size", size.toString());
    return url.toString();
  } catch (error) {
    console.error("Error creating favicon URL:", error);
    return "";
  }
}

/**
 * Simple debounce helper
 */
export function debounce<T extends (...args: any[]) => any>(
  func: T,
  wait: number,
): (...args: Parameters<T>) => void {
  let timeout: any;
  return (...args: Parameters<T>) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => func(...args), wait);
  };
}

/**
 * Helper to escape HTML to prevent XSS
 */
export function escapeHtml(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Helper to highlight search query in text
 */
export function highlightText(text: string, query: string): string {
  if (!query) return escapeHtml(text);
  const escapedText = escapeHtml(text);
  const escapedQuery = escapeHtml(query);
  const escapedRegExQuery = escapedQuery.replace(/[-\\^$*+?.()|[\]{}]/g, "\\$&");
  const regex = new RegExp(`(${escapedRegExQuery})`, "gi");
  return escapedText.replace(regex, `<span class="search-highlight">$1</span>`);
}

export interface BreadcrumbItem {
  id: string;
  title: string;
}

/**
 * Shared logic to apply theme from settings object
 */
export function applySharedTheme(settings: any) {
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
}

/**
 * Shared bookmark search logic
 */
export async function searchBookmarks(
  query: string,
  filter: "all" | "folders" | "bookmarks" | "recent",
  limit: number = 100,
): Promise<chrome.bookmarks.BookmarkTreeNode[]> {
  try {
    let results: chrome.bookmarks.BookmarkTreeNode[] = [];
    if (filter === "recent") {
      const recentItems = await chrome.bookmarks.getRecent(limit);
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
      if (filter === "folders") {
        results = searchResults.filter((item) => !item.url);
      } else if (filter === "bookmarks") {
        results = searchResults.filter((item) => !!item.url);
      } else {
        results = searchResults;
      }
      if (results.length > limit) {
        results = results.slice(0, limit);
      }
    }
    return results;
  } catch (error) {
    console.error("Shared search bookmarks failed:", error);
    return [];
  }
}

/**
 * Render shared breadcrumbs
 */
export function renderSharedBreadcrumbs(
  container: HTMLElement,
  history: BreadcrumbItem[],
  customizations: Record<string, FolderCustomization>,
  onNavigate: (id: string, index: number) => void,
  onDrop?: (draggedId: string, targetId: string) => void,
) {
  container.innerHTML = "";
  const fragment = document.createDocumentFragment();

  history.forEach((item, index) => {
    const isLast = index === history.length - 1;
    const span = document.createElement("span");
    span.className = `breadcrumb-item ${isLast ? "active" : ""}`;

    const customization = customizations[item.id];
    let displayTitle = item.title || "Home";
    if (customization?.emoji && item.id !== "0") {
      displayTitle = `${customization.emoji} ${displayTitle}`;
    }
    span.textContent = displayTitle;

    if (!isLast) {
      span.addEventListener("click", () => onNavigate(item.id, index));

      if (onDrop && item.id !== "0") {
        span.addEventListener("dragover", (e) => {
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
          span.classList.add("drop-target");
        });
        span.addEventListener("dragenter", (e) => {
          e.preventDefault();
          span.classList.add("drop-target");
        });
        span.addEventListener("dragleave", () => span.classList.remove("drop-target"));
        span.addEventListener("drop", async (e) => {
          e.preventDefault();
          span.classList.remove("drop-target");
          const draggedId = e.dataTransfer?.getData("text/plain");
          if (draggedId && draggedId !== item.id) {
            onDrop(draggedId, item.id);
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

  container.appendChild(fragment);
  setTimeout(() => {
    container.scrollLeft = container.scrollWidth;
  }, 50);
}
