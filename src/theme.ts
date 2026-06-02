export interface ThemeSettings {
  themeAccent?: string;
  themeBgLight?: string;
  themeBgDark?: string;
  themeMode?: "system" | "light" | "dark";
  themeFontSize?: "small" | "medium" | "large";
  themeFontFamily?: string;
  customFontFamily?: string;
  customFontUrl?: string;
}

/**
 * Helper to convert Hex to HSL color space.
 */
function hexToHsl(hex: string): { h: number; s: number; l: number } {
  hex = hex.replace(/^#/, "");

  // Standardize 3-character hex to 6-character
  if (hex.length === 3) {
    hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  }

  const r = parseInt(hex.substring(0, 2), 16) / 255;
  const g = parseInt(hex.substring(2, 4), 16) / 255;
  const b = parseInt(hex.substring(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }

  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

/**
 * Apply the dynamic theme colors to the document's root by injecting a style element.
 */
export function applyTheme(settings: ThemeSettings) {
  const accent = settings.themeAccent || "#f59f00";
  const bgLight = settings.themeBgLight || "#f7f7f7";
  const bgDark = settings.themeBgDark || "#121212";
  const mode = settings.themeMode || "system";
  const fontSize = settings.themeFontSize || "medium";
  const fontFamily = settings.themeFontFamily || "Outfit";
  const customFontFamily = settings.customFontFamily || "";
  const customFontUrl = settings.customFontUrl || "";

  const accentHsl = hexToHsl(accent);
  const lightHsl = hexToHsl(bgLight);
  const darkHsl = hexToHsl(bgDark);

  // 1. Derive Light Mode Variables
  const lightBgPrimary = `hsl(${lightHsl.h}, ${lightHsl.s}%, ${lightHsl.l}%)`;
  const lightBgSecondary =
    lightHsl.l > 95
      ? "#ffffff"
      : `hsl(${lightHsl.h}, ${lightHsl.s}%, ${Math.min(100, lightHsl.l + 3)}%)`;
  const lightBgTertiary = `hsl(${lightHsl.h}, ${lightHsl.s}%, ${Math.max(0, lightHsl.l - 4)}%)`;
  const lightBorder = `hsl(${lightHsl.h}, ${Math.max(0, lightHsl.s - 5)}%, ${Math.max(0, lightHsl.l - 10)}%)`;
  const lightTextPrimary = lightHsl.l > 50 ? "hsl(0, 0%, 15%)" : "hsl(0, 0%, 92%)";
  const lightTextSecondary = lightHsl.l > 50 ? "hsl(0, 0%, 45%)" : "hsl(0, 0%, 60%)";

  // 2. Derive Dark Mode Variables
  const darkBgPrimary = `hsl(${darkHsl.h}, ${darkHsl.s}%, ${darkHsl.l}%)`;
  const darkBgSecondary = `hsl(${darkHsl.h}, ${darkHsl.s}%, ${Math.min(100, darkHsl.l + 5)}%)`;
  const darkBgTertiary = `hsl(${darkHsl.h}, ${darkHsl.s}%, ${Math.min(100, darkHsl.l + 9)}%)`;
  const darkBorder = `hsl(${darkHsl.h}, ${Math.min(100, darkHsl.s + 2)}%, ${Math.min(100, darkHsl.l + 13)}%)`;
  const darkTextPrimary = darkHsl.l < 50 ? "hsl(0, 0%, 92%)" : "hsl(0, 0%, 15%)";
  const darkTextSecondary = darkHsl.l < 50 ? "hsl(0, 0%, 60%)" : "hsl(0, 0%, 45%)";

  // 3. Derive Accent Behaviors
  const accentHoverL =
    accentHsl.l > 50 ? Math.max(0, accentHsl.l - 8) : Math.min(100, accentHsl.l + 8);
  const accentHover = `hsl(${accentHsl.h}, ${accentHsl.s}%, ${accentHoverL}%)`;
  const accentGlow = `hsla(${accentHsl.h}, ${accentHsl.s}%, ${accentHsl.l}%, 0.25)`;

  // 4. Derive Font Size Styles
  let fontSizePx = "16px";
  if (fontSize === "small") fontSizePx = "14px";
  if (fontSize === "large") fontSizePx = "18px";

  // Map font families to full font stacks
  const fontStacks: Record<string, string> = {
    Outfit: "'Outfit', sans-serif",
    Inter: "'Inter', sans-serif",
    Roboto: "'Roboto', sans-serif",
    "Open Sans": "'Open Sans', sans-serif",
    Lato: "'Lato', sans-serif",
    Montserrat: "'Montserrat', sans-serif",
    "Source Code Pro": "'Source Code Pro', monospace",
    Custom: customFontFamily ? `'${customFontFamily}', sans-serif` : "'Outfit', sans-serif",
  };

  const fontStack = fontStacks[fontFamily] || fontStacks["Outfit"];

  // Handle custom font URL injection
  const fontLinkId = "custom-google-font";
  let fontLinkEl = document.getElementById(fontLinkId) as HTMLLinkElement;

  if (fontFamily === "Custom" && customFontUrl) {
    if (!fontLinkEl) {
      fontLinkEl = document.createElement("link");
      fontLinkEl.id = fontLinkId;
      fontLinkEl.rel = "stylesheet";
      document.head.appendChild(fontLinkEl);
    }
    if (fontLinkEl.href !== customFontUrl) {
      fontLinkEl.href = customFontUrl;
    }
  } else if (fontLinkEl) {
    fontLinkEl.remove();
  }

  // Build the CSS dynamic text
  let dynamicCss = `
    html {
      font-size: ${fontSizePx} !important;
    }
    body, button, input, select, textarea, h1, h2, h3, h4, h5, h6 {
      font-family: ${fontStack} !important;
    }
  `;

  // Inject based on mode selection
  if (mode === "light") {
    dynamicCss += `
      :root {
        --accent-color: ${accent};
        --accent-hover: ${accentHover};
        --accent-glow: ${accentGlow};

        --bg-primary: ${lightBgPrimary};
        --bg-secondary: ${lightBgSecondary};
        --bg-tertiary: ${lightBgTertiary};
        --border-color: ${lightBorder};
        --text-primary: ${lightTextPrimary};
        --text-secondary: ${lightTextSecondary};
      }
    `;
  } else if (mode === "dark") {
    dynamicCss += `
      :root {
        --accent-color: ${accent};
        --accent-hover: ${accentHover};
        --accent-glow: ${accentGlow};

        --bg-primary: ${darkBgPrimary};
        --bg-secondary: ${darkBgSecondary};
        --bg-tertiary: ${darkBgTertiary};
        --border-color: ${darkBorder};
        --text-primary: ${darkTextPrimary};
        --text-secondary: ${darkTextSecondary};
      }
    `;
  } else {
    // System auto theme
    dynamicCss += `
      :root {
        --accent-color: ${accent};
        --accent-hover: ${accentHover};
        --accent-glow: ${accentGlow};

        --bg-primary: ${lightBgPrimary};
        --bg-secondary: ${lightBgSecondary};
        --bg-tertiary: ${lightBgTertiary};
        --border-color: ${lightBorder};
        --text-primary: ${lightTextPrimary};
        --text-secondary: ${lightTextSecondary};
      }

      @media (prefers-color-scheme: dark) {
        :root {
          --accent-color: ${accent};
          --accent-hover: ${accentHover};
          --accent-glow: ${accentGlow};

          --bg-primary: ${darkBgPrimary};
          --bg-secondary: ${darkBgSecondary};
          --bg-tertiary: ${darkBgTertiary};
          --border-color: ${darkBorder};
          --text-primary: ${darkTextPrimary};
          --text-secondary: ${darkTextSecondary};
        }
      }
    `;
  }

  const styleId = "dynamic-theme-style";
  let styleEl = document.getElementById(styleId) as HTMLStyleElement;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }

  styleEl.textContent = dynamicCss;
}
