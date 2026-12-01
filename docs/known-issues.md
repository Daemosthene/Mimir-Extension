# Known issues and follow-ups

No open issues. Notes on what was fixed, in case something similar comes back:

## Fixed: "PDF reading stalls", "intermittent chat", "history entry" test failures

**What it looked like:** in the end-to-end suite, the PDF checks always failed with the panel showing
"Reading the PDF…", and the first chat question and opening a history entry failed now and then.

**Real cause:** the test, not Mimir. Playwright's `page.waitForFunction()` runs its condition through
`eval`, which Mimir's extension pages correctly forbid (`script-src 'self'`). Every such wait failed
instantly, the error was swallowed by `.catch(() => {})`, and the checks ran a moment after the work
had started. Manual use was never affected.

**Fix:** `tests/e2e/run.mjs` now waits with `waitUntil()`, which polls with `page.evaluate()`. The
history check also compares against the entry it actually opens. All 135 checks pass.

**Also changed while investigating (kept, as they make PDF reading sturdier):**
- The PDF download happens in the background service worker (`fetchPdf`), with a 45-second limit and a
  check that the response really is a PDF (a sign-in page gets a clear message instead of a parse error).
- The side panel gives up after 50 seconds if no reply comes back, so it can't stay on "Reading…".
- The PDF test serves its file from a real local web server instead of Playwright's request routing.

When writing new e2e checks for extension pages: use `waitUntil(page, () => …)`, never
`page.waitForFunction`.
