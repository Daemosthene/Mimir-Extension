# Mimir

AI tools for the text you're reading: summarize, explain, define, translate, rewrite,
and quiz yourself, with results in Chrome's side panel.

**Version 4.1.0** · Manifest V3 · TypeScript + [WXT](https://wxt.dev)

## Using Mimir

- **Right-click** selected text → **Mimir Tools** → pick a tool. The result streams into the side panel.
- **Keyboard shortcuts:** `Ctrl+Shift+1` Summarize, `2` Explain Like I'm 5, `3` Citation Finder, `4` Translate.
- **Toolbar popup:** every tool, **Blink** (a quick one-line answer), **Enter Prompt**, the prompt editor, bubble mode, and the theme setting.
- **Side panel:** re-run another tool on the same text, ask follow-up questions, upload an image, copy the result, or open it in the editor.
- **Chat with the page:** right-click → **Mimir Tools → Chat with this page**, or ask follow-ups under any result.
- **On-device AI:** where Chrome's built-in model is available, Summarize, Explain, Translate, Definition and page
  chat run on the user's computer: free for them, zero cost for us, and the text never leaves the device. Settings →
  *AI processing* chooses Automatic, Only on this device, or Always cloud.
- **History:** recent results are saved locally and searchable (🕘 in the side panel); can be turned off or cleared.
- **Export:** any result as Markdown (download or copy); flashcards as an Anki import file; all history as Markdown.
- **Rewrite with Mimir:** right-click selected text in any text box → professional, fix grammar, shorter, or
  friendlier. Replaced in place; `Ctrl+Z` undoes it.
- **YouTube:** on a video, tools use its captions instead of the page's text.
- **Command palette:** `Ctrl+K` (`⌘K` on Mac) in the popup or side panel runs any tool or command by name.
- **Bubble mode:** a small floating toolbox on the page itself.
- **Languages:** English, Spanish, French, German and Brazilian Portuguese (follows Chrome's language).
- First install opens a short welcome page.

### Study aids, not answer machines

Mimir helps people understand and do their own work:

- **Practice questions** (multiple choice / true-false): Mimir explains what each option means and why it is or
  isn't correct, then gives the best-supported answer and a tip for similar questions.
- **Writing help** (prompt editor and Enter Prompt): an outline, thesis ideas and feedback on drafts, never a
  finished essay.
- **Image questions:** explains the concepts and reasoning, and outlines writing prompts instead of writing them.
- **Vary style** (prompt editor): varies sentence structure and wording of the user's own text.
- **AI Detector:** estimates whether text was AI-written.

The prompts live in the server's `lib/prompts.js`.

### Free and Pro

| | Free | Pro |
| --- | --- | --- |
| Summarize, Explain Like I'm 5, Translate, Definition | ✔ (daily fair-use cap) | ✔ |
| Turn Professional, Socratic Review, Daily Brief, Citation Finder, Flashcards, Upload Image, Enter Prompt, Blink, AI Detector | 1 use/day each | Unlimited |

Payments run through [ExtensionPay](https://extensionpay.com) (Stripe). The price is set in the
ExtensionPay dashboard and shown live in the extension. The server checks Pro status on every request.

Privacy policy: <https://mimir-server-daemosthene-mimir-extension.vercel.app/privacy>

## Development

Requires Node 20+.

```bash
npm install          # also runs `wxt prepare` (generates types)
npm run dev          # opens Chrome with the extension loaded and hot reload
npm run build        # production build → dist/chrome-mv3 (load unpacked, or zip for the store)
npm run zip          # store-ready zip
```

### Checks

```bash
npm run check        # typecheck + lint + unit tests
npm run test:e2e     # builds to a temp folder and drives the real extension in Chromium,
                     # including an axe-core accessibility audit of every page
```

### Strings and translations

Edit `scripts/locales.py` (every language must have every key), then run
`python scripts/locales.py`. The non-English strings are first-pass translations: have a native
speaker review them before relying on them in the store listing.

The end-to-end test mocks Mimir's server and ExtensionPay, so it never touches real services.
It needs a Playwright Chromium (`npx playwright install chromium`), or set `CHROME_EXE` to a
Chromium build.

### Project layout

```
src/
  entrypoints/
    background.ts          service worker: context menu, shortcuts, Pro status, proxy for the bubble
    bubble.ts              injected on demand by the popup → src/bubble/ui.ts
    extpay.content.ts      ExtensionPay's purchase notification (extensionpay.com only)
    popup/                 toolbar popup (tools, Blink, Enter Prompt, settings, upgrade)
    sidepanel/             results, chips, follow-ups, image upload
    prompt-editor/         rich-text editor with humanizer and .doc export
    welcome/               first-install onboarding page
  lib/                     shared, unit-tested modules (api, tools, markdown, i18n, palette, theme, history,
                           export, youtube, rewrite, …)
  lib/ai/                  engine.ts picks on-device (ondevice.ts) or cloud (cloud.ts) per request
  bubble/ui.ts             floating in-page toolbox (Shadow DOM, keyboard accessible)
public/                    icons (one set per theme), fonts, _locales (generated)
scripts/locales.py         source of truth for UI strings → public/_locales/*/messages.json
tests/unit/                Vitest
tests/e2e/                 Playwright
docs/chrome-web-store.md   privacy-practices answers for the Web Store listing
legacy/                    the pre-WXT webpack version, kept for reference only
```

### How a tool runs

1. A right-click, shortcut, or popup click opens the side panel. This must happen inside the
   user's gesture, so it's done first.
2. The background reads the selection (or page text) through `activeTab`, checks the local free
   counter, and posts a job to `chrome.storage.session`.
3. The side panel picks up the job and streams the answer from `/api/mimir`, sending the
   install ID and ExtensionPay key as headers.
4. The server enforces rate limits and the free tier, checks Pro with ExtensionPay, and streams
   the OpenAI response back.

Server code lives in the separate `mimir-server` project (Vercel).
