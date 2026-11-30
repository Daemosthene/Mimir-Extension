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

/** Toolbar icon set for a theme (generated into public/icons). */
export function iconPaths(theme: ThemeKey): Record<string, string> {
  const paths: Record<string, string> = {};
  for (const size of [16, 32, 48, 128]) paths[size] = `/icons/${theme}-${size}.png`;
  return paths;
}
