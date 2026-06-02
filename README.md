<img src="src/icons/icon.svg" width="64" alt="beautabs icon">

# beautabs

A Chrome extension that hibernates inactive tabs, preserves pinned workspaces across sessions, and replaces the new tab page with a customizable dashboard.

## Features

**Tab hibernation**: Discards inactive tabs after a configurable timeout to free memory. Audible tabs, active tabs, and whitelisted domains are exempt. Apply it to regular tabs, pinned tabs, or both.

**Pinned tab persistence**: Tracks your pinned tabs and restores closed ones when a new browser session starts, preserving their order.

**Bookmarks sidebar**: Opens with `Alt+Shift+B`. Full-text search, folder navigation, favicon display, per-folder emoji/color customization. Right-click any item to open it in a new tab or incognito window, copy its URL, or copy it as a markdown link.

**Custom new tab page**: Replaces the browser's new tab with a clock, search bar, and bookmarks in dashboard or minimalist layout. Configure custom backgrounds, 24-hour clock, and gradient overlays.

**Theming**: Set accent color, background colors, font family (including custom Google Fonts URLs), font size, and light/dark/system mode.

## Installation

> [!NOTE]
> The extension is not on the Chrome Web Store. Load it unpacked from the `dist/` folder.

```bash
pnpm install
pnpm build
```

In Chrome: **Extensions → Load unpacked → select the `dist/` folder**.

For development with file watching:

```bash
node build.js --watch
```

## Configuration

Open **Options** (right-click the extension icon) to configure:

| Setting | Default | Description |
| --- | --- | --- |
| Hibernation timeout | 30 min | Minutes of inactivity before a tab is discarded |
| Hibernate regular tabs | On | Apply timeout to non-pinned tabs |
| Hibernate pinned tabs | On | Apply timeout to pinned tabs |
| Persist pinned tabs | On | Restore closed pinned tabs on browser start |
| Exception domains | — | Domains exempt from hibernation |
| Exempt audible tabs | On | Tabs playing audio skip hibernation |
| Active tab scope | All windows | Whether only the focused window's active tab is exempt |
| Bookmarks sidebar | On | Enable the side panel |
| Sidebar root folder | Root | Which bookmark folder the sidebar starts in |
| New tab page | Dashboard | Override the new tab page (dashboard / minimalist / off) |

## Tech stack

- TypeScript, Chrome Manifest v3 (service worker)
- [Rolldown](https://rolldown.rs/) for bundling
- [LightningCSS](https://lightningcss.dev/) for CSS minification
- [Vitest](https://vitest.dev/) for unit tests
- [oxlint](https://oxc.rs/docs/guide/usage/linter.html) + [oxfmt](https://github.com/nicolo-ribaudo/oxfmt) for linting and formatting

## Development

```bash
pnpm test        # run unit tests
pnpm lint        # lint with oxlint
pnpm format      # format with oxfmt
```
