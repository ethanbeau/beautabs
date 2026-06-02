import { getSettings } from "../../storage";

export async function handleNewTabRedirect(tabId: number, url?: string, pendingUrl?: string) {
  const settings = await getSettings();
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
