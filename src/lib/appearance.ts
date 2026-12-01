// Appearance: the free accent colour plus Pro-only theme packs, a custom accent and
// animations. Every page (popup, side panel, editor, welcome) calls applyAppearance()
// so they all look the same; Pro extras quietly fall back to Classic if Pro lapses.
import { browser } from "wxt/browser";
import { runeDataUrl } from "./rune-icon";
import { accentFor, iconPaths, isHexColor, isThemeKey, paletteForColor, type ThemeKey, type ThemePalette } from "./theme";

export const PACK_KEY = "themePack";
export const CUSTOM_ACCENT_KEY = "customAccent";
export const MOTION_KEY = "animations";
export const APPEARANCE_KEYS = ["theme", PACK_KEY, CUSTOM_ACCENT_KEY, MOTION_KEY, "isProUser"] as const;

export interface Pack {
  scheme: "dark" | "light";
  bg: string;
  surface: string;
  /** Raised controls and hovers: the lightest surface on dark packs, the darkest on light ones. */
  surface2: string;
  border: string;
  text: string;
  text2: string;
  text3: string;
  icon: string;
  /** Small tinted backgrounds (status dots, chips) and errors. */
  success: string;
  danger: string;
  /** The pack's signature accent (matches its icon). Classic has none: it uses the Theme color. */
  accent?: string;
  /** The Pro badge's colours on this pack. */
  badgeBg: string;
  badgeFg: string;
}

/** All text colours here meet WCAG AA (4.5:1) on bg, surface and surface2 (see tests). */
export const PACKS = {
  classic: {
    scheme: "dark", bg: "#1b1c1f", surface: "#24262a", surface2: "#2e3135", border: "#3a3d42",
    text: "#e8eaed", text2: "#c4c8cf", text3: "#a2a8af", icon: "#b4b8bf", success: "#7fd18b", danger: "#f28b82",
    badgeBg: "#f0b44c", badgeFg: "#1b1405"
  },
  midnight: {
    scheme: "dark", bg: "#0b1020", surface: "#131a2e", surface2: "#1c2541", border: "#2c3760",
    text: "#e6ebf5", text2: "#bcc6dc", text3: "#99a5c2", icon: "#aab5cf", success: "#7fd6a6", danger: "#ff9b93",
    accent: "#9db8ff", badgeBg: "#9db8ff", badgeFg: "#0b1020"
  },
  forest: {
    scheme: "dark", bg: "#111914", surface: "#19241d", surface2: "#223027", border: "#324438",
    text: "#e5eee7", text2: "#bfcec3", text3: "#9cb0a1", icon: "#adc0b2", success: "#8fdca6", danger: "#f4a097",
    accent: "#8fdca6", badgeBg: "#8fdca6", badgeFg: "#0f1f15"
  },
  nord: {
    scheme: "dark", bg: "#2e3440", surface: "#3b4252", surface2: "#434c5e", border: "#55607a",
    text: "#eceff4", text2: "#dbe1ea", text3: "#c2cad8", icon: "#cfd6e2", success: "#b5d39c", danger: "#f8bcc0",
    accent: "#88c0d0", badgeBg: "#88c0d0", badgeFg: "#2e3440"
  },
  parchment: {
    scheme: "light", bg: "#f4efe6", surface: "#fbf8f2", surface2: "#ece4d5", border: "#d6cab5",
    text: "#2b2620", text2: "#463e35", text3: "#5f554a", icon: "#544b41", success: "#2f6b3c", danger: "#a3322a",
    accent: "#8a5a2b", badgeBg: "#8a5a2b", badgeFg: "#fbf2e2"
  }
} as const satisfies Record<string, Pack>;

export type PackKey = keyof typeof PACKS;
export const PACK_KEYS = Object.keys(PACKS) as PackKey[];
/** Packs everyone gets; the rest are Pro. */
export const FREE_PACKS: ReadonlySet<PackKey> = new Set(["classic"]);

export function isPackKey(value: unknown): value is PackKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PACKS, value);
}

export interface AppearanceSettings {
  theme?: unknown;
  themePack?: unknown;
  customAccent?: unknown;
  animations?: unknown;
  isProUser?: unknown;
}

export interface Appearance {
  /** The free accent preset (also picks the toolbar PNGs). */
  theme: ThemeKey;
  packKey: PackKey;
  pack: Pack;
  palette: ThemePalette;
  /** Pro animations, before the reduced-motion check (CSS does that). */
  motion: boolean;
  /** The custom accent in use, if any (drives the toolbar icon). */
  customAccent: string | null;
  isPro: boolean;
}

/** What the user's settings resolve to: Pro extras apply only while they're Pro. */
export function resolveAppearance(settings: AppearanceSettings): Appearance {
  const isPro = settings.isProUser === true;
  const packKey: PackKey = isPackKey(settings.themePack) && (isPro || FREE_PACKS.has(settings.themePack)) ? settings.themePack : "classic";
  const pack = PACKS[packKey];
  const customAccent = isPro && isHexColor(settings.customAccent) ? settings.customAccent.toLowerCase() : null;
  // Custom colour > the pack's own accent > the free Theme color (Classic).
  const packAccent: string | undefined = "accent" in pack ? pack.accent : undefined;
  const palette = paletteForColor(customAccent ?? packAccent ?? accentFor(settings.theme), pack.surface2);
  const motion = isPro && settings.animations !== false; // on by default for Pro
  const theme: ThemeKey = isThemeKey(settings.theme) ? settings.theme : "default";
  return { theme, packKey, pack, palette, motion, customAccent, isPro };
}

export async function loadAppearance(): Promise<Appearance> {
  return resolveAppearance(await browser.storage.local.get([...APPEARANCE_KEYS]));
}

/**
 * Sets the shared CSS variables (each page's stylesheet maps its own names onto these)
 * and data attributes: data-pack, data-scheme, data-motion.
 */
export function applyAppearance(root: HTMLElement, a: Appearance): void {
  const { pack, palette } = a;
  const vars: Record<string, string> = {
    "--bg": pack.bg,
    "--surface": pack.surface,
    "--surface-2": pack.surface2,
    "--surface-hover": pack.surface2,
    "--surface-strong": pack.surface2,
    "--page": pack.surface,
    "--border": pack.border,
    "--divider": pack.border,
    "--text": pack.text,
    "--text-2": pack.text2,
    "--text-3": pack.text3,
    "--muted": pack.text3,
    "--icon": pack.icon,
    "--success": pack.success,
    "--danger": pack.danger,
    "--badge-bg": pack.badgeBg,
    "--badge-fg": pack.badgeFg,
    // accent: --accent (side panel) and --accent-text (popup, editor) are the text-safe accent
    "--accent": palette.text,
    "--accent-text": palette.text,
    "--accent-color": palette.fill,
    "--accent-fill": palette.fill,
    "--on-accent": palette.onFill
  };
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  root.style.colorScheme = pack.scheme;
  root.dataset.pack = a.packKey;
  root.dataset.scheme = pack.scheme;
  root.dataset.motion = a.motion ? "on" : "off";
  // Icons written straight into the HTML need this for the "draw on hover" animation.
  root.querySelectorAll("svg path:not([pathLength])").forEach((p) => p.setAttribute("pathLength", "1"));
}

/** The Mimir logo for page headers: the theme's PNG, or drawn in the custom colour. */
/** The fixed icon set (16–128 px) for a pack; Classic follows the theme colour. */
export function packIconPaths(packKey: PackKey, theme: ThemeKey = "default"): Record<string, string> {
  if (packKey === "classic") return iconPaths(theme);
  const paths: Record<string, string> = {};
  for (const size of [16, 32, 48, 128]) paths[size] = `/icons/pack-${packKey}-${size}.png`;
  return paths;
}

/** The toolbar/logo icon set for these settings, or null when a custom colour is drawn instead. */
export function iconPathsFor(a: Appearance): Record<string, string> | null {
  return a.customAccent ? null : packIconPaths(a.packKey, a.theme);
}

/** The Mimir logo for page headers: drawn in the custom colour, else the pack's (or theme's) icon. */
export function logoSrc(a: Appearance): string {
  const paths = iconPathsFor(a);
  return (paths ? paths[48] : runeDataUrl(a.palette)) || "/icons/default-48.png";
}

/** Applies now and again whenever a setting changes. Returns the current appearance via the callback. */
export function watchAppearance(root: HTMLElement, onChange?: (a: Appearance) => void): void {
  const refresh = async () => {
    const a = await loadAppearance();
    applyAppearance(root, a);
    onChange?.(a);
  };
  void refresh();
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && APPEARANCE_KEYS.some((k) => k in changes)) void refresh();
  });
}
