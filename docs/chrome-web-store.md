# Chrome Web Store: privacy practices and listing answers

Copy these into the Developer Dashboard → **Privacy practices** tab when publishing 4.1.0.
They match what the code does as of this version — update them if data flows change.

**Localized listing:** the extension ships en, es, fr, de and pt_BR, so the dashboard will ask for a
store description per language. The manifest descriptions are in `public/_locales/*/messages.json`
(`extDescription`).

**Privacy policy URL:** `https://mimir-server-daemosthene-mimir-extension.vercel.app/privacy`

## Positioning (keep the listing consistent with this)

Mimir is a **reading and study assistant**. Describe the homework-adjacent tools as study aids, matching what
they now do:

- Practice questions → "explains each option and why", not "answers your quiz".
- Writing → "outlines, thesis ideas and feedback on your draft", not "writes your essay".
- Vary style → "vary the wording of your own writing". Do **not** mention bypassing AI detectors anywhere.
- Avoid words like "cheat", "homework answers", "undetectable" in the title, description and screenshots.

Suggested short description (≤132 chars, matches `extDescription`):
> Summarize, explain, translate and rewrite the text you're reading, with results in Chrome's side panel.

## Single purpose

> Mimir helps you understand and rework text you choose on the web — summarizing, explaining,
> defining, translating, and rewriting it — and shows the results in Chrome's side panel.

## Permission justifications

| Permission | Justification |
| --- | --- |
| `activeTab` | Reads the selected text (or page text) from the current tab only when the user runs a Mimir tool from the context menu, a keyboard shortcut, or the popup. |
| `scripting` | Runs a one-off function in the active tab, after a user action: to read the selection/page text (or a YouTube video's captions), to replace text the user chose to "Rewrite with Mimir" in a text box, and to show the optional floating "bubble" the user opens from the popup. |
| `contextMenus` | Adds the "Mimir Tools" right-click menu for selected text and pages, and "Rewrite with Mimir" for text boxes. |
| `sidePanel` | Shows tool results, follow-up questions, and image uploads in Chrome's side panel. |
| `storage` | Saves settings (theme), daily free-use counters, Pro status, and a random install ID on the device. |
| `alarms` | Re-checks the user's Pro subscription status once a day and when a billing period ends. |
| Host: `https://mimir-server-daemosthene-mimir-extension.vercel.app/*` | Mimir's own API server, which sends the user's chosen text to the AI provider and returns the result. |
| Host: `https://extensionpay.com/*` | Payment provider. A content script on this site only lets ExtensionPay notify Mimir when a purchase completes. |

**Remote code:** No. All JavaScript is packaged in the extension. (The server returns text results, never code.)

## Data usage (the checkboxes)

Collected / transmitted:

- **Website content** — ✅ Yes. Text the user selects (or page text, or a YouTube video's captions), text they ask Mimir to rewrite in a text box, and images they upload are sent to Mimir's server and OpenAI to produce results, only when the user runs a tool, and only when the tool isn't handled by Chrome's on-device AI. Not stored on the server.
- **Personally identifiable information** — ✅ Yes, *only for paying users*: email address, collected by ExtensionPay/Stripe during checkout. Mimir's own code never handles it.
- **Financial and payment information** — ✅ Yes, *handled entirely by ExtensionPay/Stripe* on their pages.
- **Authentication information** — ❌ No (the ExtensionPay key is a random identifier, not a password).
- **Health, location, personal communications, web history, user activity** — ❌ No. (Mimir's optional *History* feature keeps
  the user's own results, with page titles/URLs, in local extension storage only; it is never transmitted, so it is not
  "collected" in the Web Store's sense. The privacy policy describes it.)

Certifications (all three apply — tick them):

- ✅ I do not sell or transfer user data to third parties, outside of the approved use cases.
- ✅ I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- ✅ I do not use or transfer user data to determine creditworthiness or for lending purposes.

## Notes for reviewers (optional field)

> Mimir no longer requests access to all websites (removed in 4.1.0). It reads page content only via
> `activeTab` after an explicit user action. To test Pro features, use the "Go Pro" button; payments
> run through ExtensionPay (Stripe).
