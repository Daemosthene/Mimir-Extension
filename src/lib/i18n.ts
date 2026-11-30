// Translations come from public/_locales/<lang>/messages.json (Chrome's built-in
// i18n). English is the source of truth; tests/unit/i18n.test.ts checks that every
// locale has every key.
import { browser } from "wxt/browser";

export type Substitutions = string | number | Array<string | number>;

/** Translated string for `key`; falls back to the key itself if it's missing. */
export function t(key: string, substitutions?: Substitutions): string {
  const subs = substitutions === undefined ? undefined : ([] as Array<string | number>).concat(substitutions).map(String);
  try {
    // The generated WXT types only know static keys; tool keys are built at runtime.
    const message = (browser.i18n.getMessage as (k: string, s?: string[]) => string)(key, subs);
    return message || key;
  } catch {
    return key;
  }
}

/**
 * Fills elements marked with data-i18n* attributes:
 *   data-i18n=<key>              → textContent
 *   data-i18n-placeholder=<key>  → placeholder
 *   data-i18n-title=<key>        → title
 *   data-i18n-aria-label=<key>   → aria-label
 */
export function localizeDom(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n!); });
  root.querySelectorAll<HTMLElement>("[data-i18n-placeholder]").forEach((el) => {
    el.setAttribute("placeholder", t(el.dataset.i18nPlaceholder!));
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => { el.title = t(el.dataset.i18nTitle!); });
  root.querySelectorAll<HTMLElement>("[data-i18n-aria-label]").forEach((el) => {
    el.setAttribute("aria-label", t(el.dataset.i18nAriaLabel!));
  });
  if (root === document) document.documentElement.lang = browser.i18n.getUILanguage?.() || "en";
}
