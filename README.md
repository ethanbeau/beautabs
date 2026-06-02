# Tab Stasis ⏳

Tab Stasis manages browser memory and protects pinned workspaces in Google Chrome. The extension discards inactive tabs using `chrome.tabs.discard` based on your idle timeout settings. It also tracks pinned tabs and recreates them if you close them.

## Features

- **Auto-Hibernation:** Set a timeout in the options. The extension discards inactive tabs to free memory. It ignores active tabs and tabs playing audio.
- **Pinned Workspace Protection:** Keep your workspace intact. If you close a tracked pinned tab, the extension recreates and discards it in the background to prevent resource load.
- **Options Panel:** Manage timeouts and add baseline URLs in a dark-theme dashboard.
- **Developer Stack:** Built with TypeScript, esbuild, oxlint, oxfmt, and Vitest.

## File Structure

```text
├── dist/                      # Compiled extension bundle
├── src/
│   ├── background/
│   │   ├── modules/           # Modularized background logic
│   │   │   ├── hibernation.ts # Tab hibernation rules
│   │   │   ├── navigation.ts  # Redirection and sidepanel handlers
│   │   │   ├── pinned-tabs.ts # Pinned tab baseline protection
│   │   │   ├── state.ts       # Service worker session state
│   │   │   └── utils.ts       # Shared helper functions
│   │   └── worker.ts          # Background service worker entry point
│   ├── options/
│   │   ├── options.html       # Options UI
│   │   ├── options.css        # Stylesheet
│   │   └── options.ts         # Options controller
│   ├── manifest.json          # Chrome Extension Manifest V3 config
│   ├── storage.ts             # Storage state manager
│   └── storage.test.ts        # Vitest storage unit tests
├── build.js                   # Build script
├── tsconfig.json              # TypeScript configuration
├── package.json               # Node script and dependency configuration
└── README.md                  # Project documentation
```

## Getting Started

### Prerequisites

Install [Node.js](https://nodejs.org) and [pnpm](https://pnpm.io).

### Installation

1. **Clone the repository:**

   ```bash
   git clone <repository-url>
   cd tab-stasis
   ```

2. **Install dependencies:**

   ```bash
   pnpm install
   ```

3. **Build the extension:**

   ```bash
   pnpm build
   ```

   This compiles TS files and copies assets into the `dist/` directory.

### Loading the Extension in Google Chrome

1. Open Chrome and navigate to `chrome://extensions/`.
2. Turn on **Developer mode** in the top right.
3. Click **Load unpacked** in the top left.
4. Select the `dist` directory in this project folder.
5. Right-click the extension icon and select **Options** to configure timeouts and baseline URLs.

## Development Scripts

- **Build:** `pnpm build` compiles scripts and copies assets into `dist/`.
- **Run Tests:** `pnpm test` runs Vitest unit tests.
- **Lint:** `pnpm lint` checks code health using oxlint.
- **Format:** `pnpm format` formats source code using oxfmt.
