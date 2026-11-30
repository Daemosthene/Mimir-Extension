// Applies the accent colour to the popup, including the white/black special cases.
import { paletteFor } from "@/lib/theme";

const TEXT_SELECTORS = "body, h2, .label, .settings-title, #tagline, #openSettings, .back-button";
const BUTTON_SELECTORS = ".action-button, #enterPromptBtn, #editTextBtn, #bubbleModeBtn, #generatePromptBtn, #cancelPromptBtn";
const BUTTON_SPAN_SELECTORS = ".action-button .span-mother span, .action-button .span-mother2 span";

function style(selector: string, apply: (el: HTMLElement) => void): void {
  document.querySelectorAll<HTMLElement>(selector).forEach(apply);
}

export function applyPopupTheme(theme: unknown): void {
  // Accessible variants of the theme colour (see paletteFor): buttons use `fill` with
  // `onFill` text; accent-coloured text uses `text`. Both meet WCAG AA.
  const { accent, fill, onFill, text } = paletteFor(theme);
  const root = document.documentElement.style;
  root.setProperty("--accent-color", fill);
  root.setProperty("--accent-fill", fill);
  root.setProperty("--on-accent", onFill);
  root.setProperty("--accent-text", text);

  const isWhite = accent === "#ffffff";
  const isBlack = accent === "#000000";
  root.setProperty("--text-color", isWhite || isBlack ? "#ffffff" : text);

  const textColor = isWhite || isBlack ? "#ffffff" : text;
  const buttonText = onFill;
  const buttonBorder = isBlack ? "1px solid #ffffff" : "none";

  style(TEXT_SELECTORS, (el) => { el.style.color = textColor; });
  style(BUTTON_SELECTORS, (el) => { el.style.color = buttonText; el.style.border = buttonBorder; });
  style(BUTTON_SPAN_SELECTORS, (el) => { el.style.color = buttonText; });
}
