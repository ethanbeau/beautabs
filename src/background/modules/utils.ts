export const ALARM_PREFIX = "tabstasis-idle-";

export function getAlarmName(tabId: number): string {
  return `${ALARM_PREFIX}${tabId}`;
}

export function getTabIdFromAlarmName(name: string): number | null {
  if (name.startsWith(ALARM_PREFIX)) {
    const id = parseInt(name.substring(ALARM_PREFIX.length), 10);
    return isNaN(id) ? null : id;
  }
  return null;
}

/**
 * Helper to normalize URLs for duplicate comparison (ignores trailing slashes)
 */
export function normalizeUrl(urlStr: string): string {
  try {
    const url = new URL(urlStr);
    return url.origin + url.pathname.replace(/\/$/, "");
  } catch {
    return urlStr;
  }
}

/**
 * Checks if a hostname matches any entry in the exceptions list.
 */
export function isHostExempt(url: string, exceptionsList: string[]): boolean {
  try {
    const urlObj = new URL(url);
    const host = urlObj.hostname.toLowerCase();

    return exceptionsList.some((domain) => {
      const cleanDomain = domain.trim().toLowerCase();
      if (!cleanDomain) return false;
      return host === cleanDomain || host.endsWith("." + cleanDomain);
    });
  } catch {
    return false;
  }
}
