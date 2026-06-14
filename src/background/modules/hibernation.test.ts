import { beforeEach, describe, expect, it, vi } from "vitest";
import { isTabExempt } from "./hibernation";
import { setCachedSettings } from "./state";
import { DEFAULT_SETTINGS } from "../../storage";

function makeTab(overrides: Partial<chrome.tabs.Tab> = {}): chrome.tabs.Tab {
  return {
    id: 1,
    index: 0,
    windowId: 1,
    url: "https://example.com",
    active: false,
    pinned: false,
    discarded: false,
    highlighted: false,
    incognito: false,
    selected: false,
    autoDiscardable: true,
    groupId: -1,
    ...overrides,
  } as chrome.tabs.Tab;
}

beforeEach(() => {
  setCachedSettings(DEFAULT_SETTINGS);
  (globalThis as any).chrome = {
    windows: {
      getLastFocused: vi.fn(() => Promise.resolve({ id: 1 })),
    },
  };
});

describe("isTabExempt", () => {
  it("exempts tabs with no id", async () => {
    const tab = makeTab({ id: undefined });
    expect(await isTabExempt(tab)).toBe(true);
  });

  it("exempts chrome:// URLs", async () => {
    const tab = makeTab({ url: "chrome://newtab/" });
    expect(await isTabExempt(tab)).toBe(true);
  });

  it("exempts tabs with no url", async () => {
    const tab = makeTab({ url: undefined });
    expect(await isTabExempt(tab)).toBe(true);
  });

  it("exempts regular tabs when hibernateRegularTabs is false", async () => {
    setCachedSettings({ ...DEFAULT_SETTINGS, hibernateRegularTabs: false });
    const tab = makeTab({ pinned: false });
    expect(await isTabExempt(tab)).toBe(true);
  });

  it("exempts pinned tabs when hibernatePinnedTabs is false", async () => {
    setCachedSettings({ ...DEFAULT_SETTINGS, hibernatePinnedTabs: false });
    const tab = makeTab({ pinned: true });
    expect(await isTabExempt(tab)).toBe(true);
  });

  it("exempts active tab when exemptActiveOnlyFocused is false (default)", async () => {
    const tab = makeTab({ active: true, windowId: 1 });
    expect(await isTabExempt(tab)).toBe(true);
  });

  it("exempts active tab in focused window when exemptActiveOnlyFocused is true", async () => {
    setCachedSettings({ ...DEFAULT_SETTINGS, exemptActiveOnlyFocused: true });
    (globalThis as any).chrome.windows.getLastFocused = vi.fn(() => Promise.resolve({ id: 1 }));
    const tab = makeTab({ active: true, windowId: 1 });
    expect(await isTabExempt(tab)).toBe(true);
  });

  it("does NOT exempt active tab in non-focused window when exemptActiveOnlyFocused is true", async () => {
    setCachedSettings({ ...DEFAULT_SETTINGS, exemptActiveOnlyFocused: true });
    (globalThis as any).chrome.windows.getLastFocused = vi.fn(
      () => Promise.resolve({ id: 2 }), // different window is focused
    );
    const tab = makeTab({ active: true, windowId: 1 });
    expect(await isTabExempt(tab)).toBe(false);
  });

  it("conservatively exempts active tab when getLastFocused throws", async () => {
    setCachedSettings({ ...DEFAULT_SETTINGS, exemptActiveOnlyFocused: true });
    (globalThis as any).chrome.windows.getLastFocused = vi.fn(() =>
      Promise.reject(new Error("no windows")),
    );
    const tab = makeTab({ active: true, windowId: 1 });
    // Should return true (exempt) — not false — so we don't schedule a
    // hibernation alarm for a tab the user is actively looking at.
    expect(await isTabExempt(tab)).toBe(true);
  });

  it("exempts audible tab when exemptAudible is true", async () => {
    setCachedSettings({ ...DEFAULT_SETTINGS, exemptAudible: true });
    const tab = makeTab({ audible: true });
    expect(await isTabExempt(tab)).toBe(true);
  });

  it("does not exempt audible tab when exemptAudible is false", async () => {
    setCachedSettings({ ...DEFAULT_SETTINGS, exemptAudible: false });
    const tab = makeTab({ audible: true });
    expect(await isTabExempt(tab)).toBe(false);
  });

  it("exempts domain on exceptions list", async () => {
    setCachedSettings({ ...DEFAULT_SETTINGS, exceptionsList: ["example.com"] });
    const tab = makeTab({ url: "https://example.com/page" });
    expect(await isTabExempt(tab)).toBe(true);
  });

  it("does not exempt a non-matching domain", async () => {
    setCachedSettings({ ...DEFAULT_SETTINGS, exceptionsList: ["other.com"] });
    const tab = makeTab({ url: "https://example.com/page" });
    expect(await isTabExempt(tab)).toBe(false);
  });

  it("does not exempt an inactive non-audible non-excepted http tab", async () => {
    const tab = makeTab({ active: false, audible: false });
    expect(await isTabExempt(tab)).toBe(false);
  });
});
