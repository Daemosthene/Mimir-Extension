// Applies Mimir's appearance (theme colour, Pro packs, custom colour, animations) to the
// popup and keeps the header logo in step.
import { applyAppearance, logoSrc, type Appearance } from "@/lib/appearance";

export function applyPopupAppearance(a: Appearance): void {
  applyAppearance(document.documentElement, a);
  const logo = document.getElementById("brandLogo") as HTMLImageElement | null;
  if (logo) logo.src = logoSrc(a);
}
