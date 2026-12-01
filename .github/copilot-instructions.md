# Mimir: guide for AI coding assistants

Chrome MV3 extension built with **WXT + TypeScript** (`src/`). See README.md for the layout.

## Rules that matter

- **Never render model output as HTML.** Use `renderMarkdown()` / `escapeHtml()` from `src/lib/markdown.ts`,
  or `textContent`. This matters most in `src/pick/picker.ts`, which runs inside web pages.
- **All server calls go through `apiFetch()`** (`src/lib/api.ts`), or the background proxy from page
  context. It adds the install ID and ExtensionPay key headers and refuses non-Mimir URLs.
- **`chrome.sidePanel.open()` must be called synchronously inside the user's gesture.** Open first,
  then await anything else (see `openSidePanel()` in `src/lib/jobs.ts`).
- **No broad host permissions.** Pages are read only via `activeTab` + `scripting` after a user action.
  Don't add `<all_urls>` or always-on content scripts.
- **The server is the source of truth for Pro and limits.** `isProUser` and the local usage counter in
  `chrome.storage.local` only drive the UI. Gated tool names must match `GATED_TOOLS` on the server;
  prompt actions (`Essay Response`, `Answer MCQ`, `Generate Essay`) count as `Enter Prompt`.
- **Every user-facing string is translated.** Add it to `scripts/locales.py` (all five languages), run
  `python scripts/locales.py`, then use `t("key")` or a `data-i18n*` attribute. Tool *action names* sent
  to the server are never translated; use `toolLabel()` for display. `tests/unit/i18n.test.ts` fails on
  missing keys.
- **AI routing goes through `src/lib/ai/engine.ts`** (`runAction` / `runChat`). Only `DEVICE_TOOLS` may run
  on-device; in "device" mode never fall back to the cloud. Built-in AI calls can be slow or hang: keep the
  timeouts and the availability cache in `ondevice.ts`, and never start a model download without a click.
- **History is local-only** (`src/lib/history.ts`); respect `historyEnabled`.
- **Colours must meet WCAG AA.** Use the CSS vars from `applyPalette()` / `paletteFor()`
  (`--accent` for accent text, `--accent-fill` + `--on-accent` for filled buttons), not the raw theme colour.
  The e2e suite runs axe-core on every page.
- Payments: ExtensionPay (`EXTPAY_ID` in `src/lib/config.ts`, must match the server's `EXTPAY_ID`).
  Keep exactly one `ExtPay()` instance in the background; `onPaid` only fires on the one that called
  `startBackground()`.

## Commands

`npm run dev` · `npm run build` (→ `dist/chrome-mv3`) · `npm run check` (types, lint, unit) · `npm run test:e2e`

`legacy/` is the old webpack version: reference only, not built, ignored by lint.
