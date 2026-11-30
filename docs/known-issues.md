# Known issues and follow-ups

## PDF reading stalls after a permission card for another site (open)

**What happens:** in the end-to-end suite, a PDF job for a site Mimir is already allowed on stalls at
"Reading the PDF…" when it comes right after a PDF job for a site that is *not* yet allowed (the panel showed
the "Allow and continue" card). The panel's `fetch()` of the PDF never resolves, even though Playwright reports
the routed response as fulfilled.

**What's been ruled out:**
- pdf.js itself: parsing the same file in the same panel works (≈400 ms); unit tests parse real PDFs.
- The pdf.js worker: it loads with the right MIME type and reports ready.
- The fetch: identical fetches from the same page, from a `storage.onChanged` callback, and after
  `permissions.contains()` all succeed in a few milliseconds, even *while* the panel's fetch is stuck.
- Extension CSP (fixed: `connect-src` now allows `https:`/`http:`), the HTTP cache (`cache: "no-store"`),
  multiple open side panels, and posting the job from the page vs. the service worker.
- A standalone run with only the allowed-site job succeeds end to end.

**Not yet known:** whether this is a Playwright/test-harness artifact or a real bug that users could hit
(e.g. a user declines permission for one site, then opens a PDF on another).

**Next steps:**
1. Reproduce manually in real Chrome: open a PDF on an unapproved site (see the card), then a PDF on an approved
   site, and run Summarize.
2. If it reproduces: try fetching from the background service worker instead of the panel, and log
   `chrome.webRequest`-level events.
3. Restore the two PDF checks in `tests/e2e/run.mjs` (isolated PDF session) to green before shipping PDFs widely.

Until then, PDF support is best-effort: selecting text inside a PDF and using the right-click menu always works.

## Intermittent: first chat question in the e2e suite

The first cloud chat question sometimes takes longer than the test's 8-second wait in the long e2e run.
It passed in most runs after the availability cache and local free-use check were added. Not seen outside the
harness.
