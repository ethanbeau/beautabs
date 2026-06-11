const normalizationCache = new Map<string, string>();

/**
 * Utility to conditionally join class names together.
 */
export function cn(...classes: (string | undefined | null | false)[]): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Helper to normalize URLs for duplicate comparison (ignores trailing slashes)
 */
export function normalizeUrl(urlStr: string): string {
  const cached = normalizationCache.get(urlStr);
  if (cached !== undefined) {
    return cached;
  }
  try {
    const url = new URL(urlStr);
    const normalized = url.origin + url.pathname.replace(/\/$/, "");
    normalizationCache.set(urlStr, normalized);
    return normalized;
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
