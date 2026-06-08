export interface ContextMenuItem {
  id: string;
  label: string;
  className?: string;
  onClick: (item: chrome.bookmarks.BookmarkTreeNode) => void;
  shouldShow?: (item: chrome.bookmarks.BookmarkTreeNode) => boolean;
}

export interface ContextMenuOptions {
  items: ContextMenuItem[];
  container: HTMLElement;
}

export function setupContextMenu(options: ContextMenuOptions) {
  const { items, container } = options;

  function hide() {
    container.style.display = "none";
  }

  function show(e: MouseEvent, item: chrome.bookmarks.BookmarkTreeNode) {
    e.preventDefault();
    container.innerHTML = "";

    items.forEach((menuItem) => {
      if (menuItem.shouldShow && !menuItem.shouldShow(item)) return;

      if (menuItem.id.startsWith("sep")) {
        const sep = document.createElement("div");
        sep.className = "context-menu-separator";
        container.appendChild(sep);
        return;
      }

      const btn = document.createElement("button");
      btn.className = "context-menu-item";
      if (menuItem.className) btn.classList.add(menuItem.className);
      btn.textContent = menuItem.label;
      btn.type = "button";
      btn.addEventListener("click", () => {
        menuItem.onClick(item);
        hide();
      });
      container.appendChild(btn);
    });

    container.style.display = "block";

    // Position the menu
    const winWidth = window.innerWidth;
    const winHeight = window.innerHeight;
    const menuWidth = container.offsetWidth || 180;
    const menuHeight = container.offsetHeight || 200;

    let posX = e.clientX;
    let posY = e.clientY;

    if (posX + menuWidth > winWidth) posX = winWidth - menuWidth - 10;
    if (posY + menuHeight > winHeight) posY = winHeight - menuHeight - 10;

    container.style.left = `${posX}px`;
    container.style.top = `${posY}px`;
  }

  // Global click to hide
  document.addEventListener("click", (e) => {
    if (!container.contains(e.target as Node)) {
      hide();
    }
  });

  document.addEventListener("scroll", hide, true);
  window.addEventListener("resize", hide);

  return { show, hide };
}
