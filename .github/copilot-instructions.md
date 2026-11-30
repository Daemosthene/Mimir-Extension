# Mimir: guide for AI coding assistants

Chrome MV3 extension built with **WXT + TypeScript** (`src/`). See README.md for the layout.

## Rules that matter

- **Never render model output as HTML.** Use `renderMarkdown()` / `escapeHtml()` from `src/lib/markdown.ts`,
  or `textContent`. This applies twice over to `src/bubble/bubble.ts`, which runs inside web pages.
- **All server calls go through `apiFetch()`** (`src/lib/api.ts`). It adds the install ID and
  ExtensionPay key headers and refuses non-Mimir URLs.
- **`chrome.sidePanel.open()` must be called synchronously inside the user's gesture.** Open first,
  then await anything else (see `openSidePanel()` in `src/lib/jobs.ts`).
- **No broad host permissions.** Pages are read only via `activeTab` + `scripting` after a user action.
  Don't add `<all_urls>` or always-on content scripts.
- **The server is the source of truth for Pro and limits.** `isProUser` and the local usage counter in
  `chrome.storage.local` only drive the UI. Gated tool names must match `GATED_TOOLS` on the server;
  prompt actions (`Essay Response`, `Answer MCQ`, `Generate Essay`) count as `Enter Prompt`.
- `src/bubble/bubble.ts` is injected with `executeScript({ func })`, so it must stay self-contained
  (no imports, no outer references).
- Payments: ExtensionPay (`EXTPAY_ID` in `src/lib/config.ts`, must match the server's `EXTPAY_ID`).
  Keep exactly one `ExtPay()` instance in the background; `onPaid` only fires on the one that called
  `startBackground()`.

## Commands

`npm run dev` · `npm run build` (→ `dist/chrome-mv3`) · `npm run check` (types, lint, unit) · `npm run test:e2e`

`legacy/` is the old webpack version: reference only, not built, ignored by lint.
