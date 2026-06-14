import { describe, it, expect, beforeEach } from "vitest";
import { isWebUrl, normalizeUrl, isHostExempt, cn } from "./utils";

// Access the module-level cache indirectly by exercising normalizeUrl
// We can't import the cache directly, but we can observe its behavior.

describe("isWebUrl", () => {
  it("returns true for http URLs", () => {
    expect(isWebUrl("http://example.com")).toBe(true);
    expect(isWebUrl("http://example.com/path?q=1")).toBe(true);
  });

  it("returns true for https URLs", () => {
    expect(isWebUrl("https://example.com")).toBe(true);
    expect(isWebUrl("https://sub.example.com/deep/path")).toBe(true);
  });

  it("returns false for chrome:// URLs", () => {
    expect(isWebUrl("chrome://newtab/")).toBe(false);
    expect(isWebUrl("chrome://extensions/")).toBe(false);
  });

  it("returns false for about: URLs", () => {
    expect(isWebUrl("about:blank")).toBe(false);
    expect(isWebUrl("about:newtab")).toBe(false);
  });

  it("returns false for empty string", () => {
    expect(isWebUrl("")).toBe(false);
  });

  it("returns false for extension URLs", () => {
    expect(isWebUrl("chrome-extension://abc123/newtab.html")).toBe(false);
  });
});

describe("normalizeUrl", () => {
  it("strips trailing slash", () => {
    expect(normalizeUrl("https://example.com/")).toBe("https://example.com");
    expect(normalizeUrl("https://example.com/path/")).toBe("https://example.com/path");
  });

  it("preserves non-trailing path", () => {
    expect(normalizeUrl("https://example.com/a/b")).toBe("https://example.com/a/b");
  });

  it("strips query string and hash", () => {
    expect(normalizeUrl("https://example.com/path?q=1")).toBe("https://example.com/path");
    expect(normalizeUrl("https://example.com/path#anchor")).toBe("https://example.com/path");
  });

  it("returns original string for invalid URLs", () => {
    expect(normalizeUrl("not a url")).toBe("not a url");
  });

  it("returns cached result on repeated call", () => {
    const first = normalizeUrl("https://example.com/cached/");
    const second = normalizeUrl("https://example.com/cached/");
    expect(first).toBe(second);
    expect(first).toBe("https://example.com/cached");
  });

  it("clears cache and continues working after CACHE_MAX_SIZE entries", () => {
    // Generate more than 500 unique URLs to trigger the cache clear
    for (let i = 0; i < 510; i++) {
      normalizeUrl(`https://unique-domain-${i}.example.com/`);
    }
    // Should still work correctly after cache clear
    expect(normalizeUrl("https://post-overflow.example.com/path/")).toBe(
      "https://post-overflow.example.com/path",
    );
  });
});

describe("isHostExempt", () => {
  it("matches exact hostname", () => {
    expect(isHostExempt("https://example.com/", ["example.com"])).toBe(true);
  });

  it("matches subdomain", () => {
    expect(isHostExempt("https://sub.example.com/", ["example.com"])).toBe(true);
  });

  it("does not match unrelated domain", () => {
    expect(isHostExempt("https://other.com/", ["example.com"])).toBe(false);
  });

  it("is case-insensitive", () => {
    expect(isHostExempt("https://EXAMPLE.COM/", ["example.com"])).toBe(true);
  });

  it("ignores empty entries in exceptions list", () => {
    expect(isHostExempt("https://example.com/", ["", "  ", "other.com"])).toBe(false);
  });

  it("returns false for invalid URL", () => {
    expect(isHostExempt("not a url", ["example.com"])).toBe(false);
  });
});

describe("cn", () => {
  it("joins non-falsy class names", () => {
    expect(cn("a", "b", "c")).toBe("a b c");
  });

  it("filters out falsy values", () => {
    expect(cn("a", false, undefined, null, "b")).toBe("a b");
  });

  it("returns empty string when all falsy", () => {
    expect(cn(false, undefined, null)).toBe("");
  });
});
