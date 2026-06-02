import type { Settings } from "../../storage";

export async function handleNewTabRedirect(
  tabId: number,
  settings: Settings,
  url?: string,
  pendingUrl?: string,
) {
  if (!settings.newTabEnabled) return;

  const targetUrl = url || pendingUrl;
  if (
    targetUrl === "chrome://newtab/" ||
    targetUrl === "about:newtab" ||
    targetUrl === "chrome://startpageshared/"
  ) {
    try {
      await chrome.tabs.update(tabId, { url: chrome.runtime.getURL("newtab/newtab.html") });
      console.log(`Tab Stasis: Redirected tab ${tabId} to custom dashboard`);
    } catch (err) {
      console.error("Tab Stasis: Failed to redirect new tab:", err);
    }
  }
}
