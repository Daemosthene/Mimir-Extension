import { browser } from "wxt/browser";

export const THEME_COLORS = {
  default: "#4287f5",
  red: "#A4262C",
  orange: "#CA5010",
  darkblue: "#40587C",
  green: "#407855",
  purple: "#8764B8",
  teal: "#038387",
  yellow: "#CEA230",
  white: "#ffffff",
  black: "#000000"
} as const;

export type ThemeKey = keyof typeof THEME_COLORS;

export function isThemeKey(value: unknown): value is ThemeKey {
  return typeof value === "string" && value in THEME_COLORS;
}

export function accentFor(theme: unknown): string {
  return isThemeKey(theme) ? THEME_COLORS[theme] : THEME_COLORS.default;
}

export async function getTheme(): Promise<ThemeKey> {
  const { theme } = await browser.storage.local.get("theme");
  return isThemeKey(theme) ? theme : "default";
}

// ---- Accessible colour variants (WCAG 2.1 AA: 4.5:1 for normal text) ----------

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}

export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Mixes `hex` toward `target` by `amount` (0–1). */
function mix(hex: string, target: string, amount: number): string {
  const a = rgb(hex);
  const b = rgb(target);
  return toHex([0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * amount) as [number, number, number]);
}

export interface ThemePalette {
  /** The brand colour as chosen. */
  accent: string;
  /** Background for filled buttons. */
  fill: string;
  /** Text on `fill` (≥ 4.5:1). */
  onFill: string;
  /** Accent-coloured text/borders on Mimir's dark surfaces (≥ 4.5:1). */
  text: string;
}

const DARKEST_SURFACE = "#2e2e2e";

/** True for a valid #rrggbb colour. */
export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

/**
 * Accessible variants of any accent colour, keeping its hue: white text on a slightly
 * darker fill where that works, otherwise dark text (yellow, white); and an accent that
 * reads as text on `surface` (lighter on dark surfaces, darker on light ones).
 */
export function paletteForColor(accentHex: string, surface: string = DARKEST_SURFACE): ThemePalette {
  const accent = isHexColor(accentHex) ? accentHex : THEME_COLORS.default;
  let fill = accent;
  let onFill = "#ffffff";
  if (contrast(accent, onFill) < 4.5) {
    let darker = accent;
    for (let step = 0.02; step <= 0.3 && contrast(darker, "#ffffff") < 4.5; step += 0.02) darker = mix(accent, "#000000", step);
    if (contrast(darker, "#ffffff") >= 4.5) fill = darker;
    else onFill = "#111111";
  }
  const towards = luminance(surface) > 0.4 ? "#000000" : "#ffffff";
  let text = accent;
  for (let step = 0.02; step <= 1 && contrast(text, surface) < 4.5; step += 0.02) text = mix(accent, towards, step);
  return { accent, fill, onFill, text };
}

export function paletteFor(theme: unknown, surface: string = DARKEST_SURFACE): ThemePalette {
  return paletteForColor(accentFor(theme), surface);
}

/** Sets --accent (text-safe), --accent-fill and --on-accent on an element. */
export function applyPalette(el: HTMLElement, theme: unknown): ThemePalette {
  const p = paletteFor(theme);
  el.style.setProperty("--accent", p.text);
  el.style.setProperty("--accent-fill", p.fill);
  el.style.setProperty("--on-accent", p.onFill);
  return p;
}

/** Toolbar icon set for a theme (generated into public/icons). */
export function iconPaths(theme: ThemeKey): Record<string, string> {
  const paths: Record<string, string> = {};
  for (const size of [16, 32, 48, 128]) paths[size] = `/icons/${theme}-${size}.png`;
  return paths;
}
