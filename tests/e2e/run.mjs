// End-to-end test of the built extension in Chromium (Playwright).
// - Builds with WXT into a temp folder (never touches dist/).
// - Mocks the Mimir server and extensionpay.com: nothing leaves the machine.
// - activeTab can't be granted without a real right-click, so the test copy's
//   manifest gets a host permission for the fake test site instead.
//
// Usage: npm run test:e2e   (set CHROME_EXE to use a specific Chromium build)
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import { makePdf } from "../fixtures/make-pdf.mjs";

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1"; // route() the service worker too

const SERVER = "https://mimir-server-daemosthene-mimir-extension.vercel.app";
const EXTPAY = "https://extensionpay.com";
const TEST_SITE = "https://example.test";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Polls a condition in the page. (page.waitForFunction runs code via eval, which Mimir's
// extension pages correctly refuse under their CSP, so it failed instantly there.)
async function waitUntil(page, condition, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      if (await page.evaluate(condition)) return true;
    } catch {
      // page busy or navigating: try again
    }
    await wait(100);
  }
  return false;
}
// Set SCREENSHOT_DIR to save screenshots of the main screens for a visual check.
async function shot(page, name, size) {
  if (!process.env.SCREENSHOT_DIR) return;
  if (size) await page.setViewportSize(size);
  await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `${name}.png`) });
}

const results = [];
const ok = (name, cond, extra = "") => {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : `  ${extra}`}`);
};

// Accessibility audit with axe-core. Evaluated as a string so the extension's CSP
// (no eval) doesn't block it; reports serious/critical WCAG 2.1 A/AA violations.
const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
// axe-core itself tries eval(), which the extension's CSP correctly refuses; errors
// raised while an audit runs are the harness's, not Mimir's.
let auditing = 0;
// Can arrive after the audit finishes; Mimir's own CSP forbids eval, so it's never ours.
const isAxeEvalError = (e) => /unsafe-eval/.test(e.message);
async function audit(page, name) {
  auditing++;
  try {
    await runAudit(page, name);
  } finally {
    await wait(100);
    auditing--;
  }
}
async function runAudit(page, name) {
  await page.evaluate(axeSource);
  const violations = await page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
    return r.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  });
  ok(`a11y: ${name}`, violations.length === 0, JSON.stringify(violations));
}

async function launch(dir, extraArgs = []) {
  return chromium.launchPersistentContext(dir, {
    ...(process.env.CHROME_EXE ? { executablePath: process.env.CHROME_EXE } : { channel: "chromium" }),
    headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, ...extraArgs]
  });
}

// ---- build -----------------------------------------------------------------
const work = mkdtempSync(path.join(tmpdir(), "mimir-e2e-"));
execSync("npx wxt build", { stdio: "inherit", env: { ...process.env, WXT_OUT_DIR: path.join(work, "out") } });
const EXT = path.join(work, "out", "chrome-mv3");
const manifestPath = path.join(EXT, "manifest.json");
const shipped = JSON.parse(readFileSync(manifestPath, "utf8"));
// http://127.0.0.1/* covers the local server the PDF test uses (match patterns ignore the port).
writeFileSync(manifestPath, JSON.stringify({ ...shipped, host_permissions: [...shipped.host_permissions, `${TEST_SITE}/*`, "https://www.youtube.com/*", "http://127.0.0.1/*"] }));

// ---- PDFs (own browser session, run first) -------------------------------------------
// Run before the main session: after it, the PDF download in a new session could stall in this
// harness (not in real use, and not when run on its own). See docs/known-issues.md.
const PDF_CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
try {
  const pdfCtx = await launch(path.join(work, "profile-pdf"));
  const pdfCalls = [];
  await pdfCtx.route(`${SERVER}/**`, (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 200, headers: PDF_CORS });
    pdfCalls.push(JSON.parse(req.postData() || "{}"));
    return route.fulfill({ status: 200, headers: PDF_CORS, contentType: "text/plain; charset=utf-8", body: "PDF summary answer" });
  });
  // A real local web server: Playwright's interception of service-worker requests can lose
  // the first response (see docs/known-issues.md), which made this check fail for the wrong reason.
  const pdfBytes = makePdf([["Cell biology notes", "Mitochondria produce ATP for the cell."], ["Ribosomes build proteins."]]);
  const pdfServer = createServer((req, res) => {
    if (req.url === "/docs/cells.pdf") {
      res.writeHead(200, { "content-type": "application/pdf", "content-length": pdfBytes.length });
      res.end(pdfBytes);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => pdfServer.listen(0, "127.0.0.1", resolve));
  const pdfUrl = `http://127.0.0.1:${pdfServer.address().port}/docs/cells.pdf`;
  let [pdfSw] = pdfCtx.serviceWorkers();
  if (!pdfSw) pdfSw = await pdfCtx.waitForEvent("serviceworker");
  const pdfPanel = await pdfCtx.newPage();
  const pdfErrors = [];

  pdfPanel.on("pageerror", (e) => { if (!auditing && !isAxeEvalError(e)) pdfErrors.push(e.message); });
  await pdfPanel.goto(`chrome-extension://${new URL(pdfSw.url()).host}/sidepanel.html`);
  await wait(500);

  // A site Mimir hasn't been allowed on yet: ask first.
  await pdfPanel.evaluate(() => chrome.storage.session.set({ mimirJob: { kind: "pdf", action: "Summarize", url: "https://other.test/paper.pdf", title: "Paper", id: crypto.randomUUID(), createdAt: Date.now() } }));
  await wait(600);
  ok("PDF on a new site asks for permission first", (await pdfPanel.isVisible("#pdf-allow")) && (await pdfPanel.textContent("#pdf-msg")).includes("other.test"));

  // A real side panel is visible while it works; a background tab here would be throttled.
  await pdfPanel.bringToFront();
  // An allowed site (the test manifest grants example.test): read and summarize.
  await pdfPanel.evaluate((url) => chrome.storage.session.set({ mimirJob: { kind: "pdf", action: "Summarize", url, title: "Cells PDF", id: crypto.randomUUID(), createdAt: Date.now() } }), pdfUrl);
  await waitUntil(pdfPanel, () => document.getElementById("result").textContent.includes("PDF summary"), 15000);
  const pdfBody = pdfCalls.find((b) => b.action === "Summarize");
  ok("PDF text is extracted and summarized", Boolean(pdfBody?.text.includes("Mitochondria produce ATP") && pdfBody.text.includes("Ribosomes build proteins")),
    JSON.stringify({ body: JSON.stringify(pdfBody)?.slice(0, 120), status: await pdfPanel.textContent("#pdf-status") }));
  ok("PDF result shows the document as its source", (await pdfPanel.textContent("#source")).includes("Cells PDF"));
  // Audit last: axe-core is injected into the page and shouldn't run before the flow under test.
  await pdfPanel.evaluate(() => chrome.storage.session.set({ mimirJob: { kind: "pdf", action: "Summarize", url: "https://other.test/paper.pdf", title: "Paper", id: crypto.randomUUID(), createdAt: Date.now() } }));
  await wait(600);
  await audit(pdfPanel, "PDF permission card");
  ok("no page errors in the PDF session", pdfErrors.length === 0, JSON.stringify(pdfErrors));
  await pdfCtx.close();
  pdfServer.close();
} catch (err) {
  ok("PDF session ran", false, String(err));
}

// ---- browser + mocks -------------------------------------------------------
const ctx = await launch(path.join(work, "profile"), ["--lang=en-US"]);

const calls = [];
const mock = { mimir: "stream", extpayPaid: false };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };

await ctx.route(`${SERVER}/**`, async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  calls.push({ host: "mimir", path: url.pathname, method: req.method(), headers: req.headers(), body: req.postData() });
  if (req.method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors });
  const body = req.postData() ? JSON.parse(req.postData()) : {};
  if (mock.mimir === "403") {
    return route.fulfill({ status: 403, headers: cors, contentType: "application/json", body: JSON.stringify({ error: "🔒 Limited to one use per day for free users." }) });
  }
  if (body.action === "Rewrite") {
    return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ result: "I can't make it tomorrow." }) });
  }
  if (body.stream && body.action === "Flashcard Generator") {
    return route.fulfill({ status: 200, headers: cors, contentType: "text/plain; charset=utf-8", body: "What is ATP?\tThe cell's energy currency\nWhich organelle makes it?\tThe mitochondrion" });
  }
  if (!body.stream && body.action === "Summarize") {
    return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ result: 'Bubble answer <img src=x onerror="window.__pwned=1">' }) });
  }
  if (!body.stream) {
    return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ result: `JSON answer for ${body.action}` }) });
  }
  return route.fulfill({ status: 200, headers: cors, contentType: "text/plain; charset=utf-8", body: "## Streamed\n**Bold** answer <img src=x onerror=alert(1)>" });
});
await ctx.route(`${EXTPAY}/**`, async (route) => {
  const url = new URL(route.request().url());
  calls.push({ host: "extpay", path: url.pathname + url.search });
  const json = (data) => route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(data) });
  if (url.pathname.endsWith("/api/new-key")) return json("newkey-abcdefgh1234");
  if (url.pathname.endsWith("/api/v2/current-plans")) return json([{ unitAmountCents: 499, currency: "usd", nickname: "monthly", interval: "month", intervalCount: 1 }]);
  if (url.pathname.endsWith("/api/v2/user")) return json({ paid: mock.extpayPaid, paidAt: mock.extpayPaid ? "2026-11-29T00:00:00Z" : null, installedAt: "2026-11-01T00:00:00Z", trialStartedAt: null });
  return route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>extensionpay page</body></html>" });
});
const YT_JSON3 = { events: [{ segs: [{ utf8: "Welcome to" }, { utf8: " cell biology." }] }, { segs: [{ utf8: "Mitochondria make ATP." }] }] };
await ctx.route("https://www.youtube.com/**", (route) => {
  const url = new URL(route.request().url());
  calls.push({ host: "youtube", path: url.pathname + url.search, method: route.request().method() });
  if (url.pathname === "/api/timedtext") {
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(YT_JSON3) });
  }
  if (url.searchParams.get("v") === "panel") {
    // A video whose transcript is only available from the "Show transcript" panel.
    return route.fulfill({
      status: 200, contentType: "text/html",
      body: `<html lang="en"><head><title>Photosynthesis lecture - YouTube</title></head><body>
<ytd-watch-metadata><div id="description">Notes in the description.
<ytd-video-description-transcript-section-renderer><button id="show-transcript">Show transcript</button></ytd-video-description-transcript-section-renderer></div></ytd-watch-metadata>
<div id="panel"></div>
<script>document.getElementById("show-transcript").addEventListener("click", () => setTimeout(() => {
  document.getElementById("panel").innerHTML = '<ytd-transcript-segment-renderer><div class="segment-timestamp">0:01</div><div class="segment-text">Plants capture light.</div></ytd-transcript-segment-renderer>' +
    '<ytd-transcript-segment-renderer><div class="segment-timestamp">0:04</div><div class="segment-text">The Calvin cycle makes sugar.</div></ytd-transcript-segment-renderer>';
}, 300));</script></body></html>`
    });
  }
  if (url.searchParams.get("v") === "broken") {
    // "Show transcript" exists but the panel never shows readable segments.
    return route.fulfill({
      status: 200, contentType: "text/html",
      body: `<html lang="en"><head><title>Broken transcript - YouTube</title></head><body>
<ytd-watch-metadata><div id="description">
<ytd-video-description-transcript-section-renderer><button>Show transcript</button></ytd-video-description-transcript-section-renderer></div></ytd-watch-metadata>
<div id="manual"><p>0:02</p><p id="manual-text">Chloroplasts hold chlorophyll, which absorbs light energy.</p></div></body></html>`
    });
  }
  if (url.searchParams.get("v") === "none") {
    // No captions and no transcript.
    return route.fulfill({
      status: 200, contentType: "text/html",
      body: `<html lang="en"><head><title>Silent timelapse - YouTube</title></head><body>
<ytd-watch-metadata><div id="description">A timelapse of a seed growing into a sunflower over thirty days.</div></ytd-watch-metadata></body></html>`
    });
  }
  return route.fulfill({
    status: 200, contentType: "text/html",
    body: `<html lang="en"><head><title>Cells explained - YouTube</title></head><body><div id="description">Like and subscribe!</div>
<script>window.ytInitialPlayerResponse = { captions: { playerCaptionsTracklistRenderer: { captionTracks: [
  { baseUrl: "https://www.youtube.com/api/timedtext?v=test&lang=en", languageCode: "en" } ] } } };</script></body></html>`
  });
});
await ctx.route(`${TEST_SITE}/**`, (r) => r.fulfill({
  status: 200, contentType: "text/html",
  body: "<html lang=\"en\"><head><title>Cells 101</title></head><body><p id=t>The mitochondria is the powerhouse of the cell.</p></body></html>"
}));
// Registered after the catch-all on purpose: Playwright matches the newest route first.
await ctx.route(`${TEST_SITE}/editor`, (r) => r.fulfill({
  status: 200, contentType: "text/html",
  body: '<html lang="en"><head><title>Compose</title></head><body><label>Message <textarea id="msg">hey i cant come tmrw, sorry</textarea></label></body></html>'
}));

try {
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");
  const extId = new URL(sw.url()).host;
  const pageUrl = (name) => `chrome-extension://${extId}/${name}.html`;
  await wait(800);

  // ---- manifest --------------------------------------------------------------
  ok("no <all_urls> or tabs permission", !JSON.stringify(shipped).includes("<all_urls>") && !shipped.permissions.includes("tabs"));
  ok("content script only on extensionpay.com", shipped.content_scripts.length === 1 && shipped.content_scripts[0].matches[0] === `${EXTPAY}/*`);
  ok("side panel declared", shipped.side_panel?.default_path === "sidepanel.html");
  const menus = await sw.evaluate(() => new Promise((r) => chrome.contextMenus.update("Summarize", {}, () => r(!chrome.runtime.lastError))));
  ok("context menu registered", menus === true);
  ok("manifest strings are localized", shipped.name === "__MSG_extName__" && shipped.default_locale === "en");

  const welcome = ctx.pages().find((p) => p.url().endsWith("/welcome.html"));
  ok("welcome page opens on first install", Boolean(welcome));
  if (welcome) {
    await welcome.waitForLoadState();
    ok("welcome page is translated and complete", (await welcome.textContent("h1")) === "Welcome to Mimir" && (await welcome.locator(".steps li").count()) === 3);
    await audit(welcome, "welcome page");
    await shot(welcome, "welcome", { width: 900, height: 1100 });
  }

  // ---- tool run → side panel -------------------------------------------------
  const page = await ctx.newPage();
  await page.goto(`${TEST_SITE}/article`);
  await page.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById("t"));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  });
  const tabId = await sw.evaluate(async (site) => (await chrome.tabs.query({ url: `${site}/*` }))[0].id, TEST_SITE);

  const panel = await ctx.newPage();
  const pageErrors = [];
  panel.on("pageerror", (e) => { if (!auditing && !isAxeEvalError(e)) pageErrors.push(`panel: ${e.message}`); });
  await panel.goto(pageUrl("sidepanel"));
  await audit(panel, "side panel (empty)");
  calls.length = 0;
  await panel.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), tabId);
  await waitUntil(panel, () => document.getElementById("result").textContent.includes("answer"), 8000);
  const html = await panel.evaluate(() => document.getElementById("result").innerHTML);
  ok("panel streams and renders the result", html.includes("<strong>Bold</strong>") && html.includes("Streamed"), html);
  ok("model HTML is escaped", !html.includes("<img"));
  const req1 = calls.find((c) => c.host === "mimir" && c.method === "POST");
  const body1 = req1 && JSON.parse(req1.body);
  ok("request uses the selection and streams", body1?.text.includes("mitochondria") && body1.stream === true && body1.action === "Summarize", JSON.stringify(body1));
  ok("install header sent", /^[0-9a-f-]{36}$/.test(req1?.headers["x-mimir-install"] ?? ""));
  ok("source link shows page title", (await panel.textContent("#source")).includes("Cells 101"));
  ok("eight tool chips", (await panel.locator(".chip").count()) === 8);
  await audit(panel, "side panel (result)");
  await shot(panel, "sidepanel-result", { width: 380, height: 640 });

  // Command palette (Ctrl+K) runs a tool on the current text
  calls.length = 0;
  await panel.keyboard.press("Control+k");
  ok("Ctrl+K opens the palette", await panel.isVisible(".mimir-palette input"));
  await audit(panel, "command palette");
  await shot(panel, "sidepanel-palette");
  await panel.keyboard.type("defin");
  ok("palette filters as you type", (await panel.locator(".mimir-palette li[role=option]").count()) === 1);
  await panel.keyboard.press("Enter");
  await wait(800);
  const viaPalette = calls.find((c) => c.host === "mimir" && c.method === "POST");
  ok("palette runs the chosen tool on the text", viaPalette && JSON.parse(viaPalette.body).action === "Definition" && JSON.parse(viaPalette.body).text.includes("mitochondria"));
  ok("palette closes after choosing", !(await panel.isVisible(".mimir-palette")));

  calls.length = 0;
  await panel.click('.chip[data-tool="Explain Like I\'m 5"]');
  await wait(800);
  const req2 = calls.find((c) => c.host === "mimir" && c.method === "POST");
  ok("chip re-runs on the same text", req2 && JSON.parse(req2.body).action === "Explain Like I'm 5" && JSON.parse(req2.body).text.includes("mitochondria"));

  // Selection-only tool with nothing selected → message, no request
  await page.evaluate(() => getSelection().removeAllRanges());
  calls.length = 0;
  await panel.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Definition" }), tabId);
  await wait(1000);
  ok("Definition without a selection asks for one", (await panel.textContent("#result")).includes("Select the word") && !calls.some((c) => c.method === "POST"));

  // ---- free limit / Pro ------------------------------------------------------
  const today = new Date().toISOString().slice(0, 10);
  await sw.evaluate((d) => chrome.storage.local.set({ isProUser: false, usage: { [d]: { "Turn Professional": 1 } } }), today);
  await panel.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), tabId);
  await wait(1200);
  calls.length = 0;
  await panel.click('.chip[data-tool="Turn Professional"]');
  await wait(1000);
  ok("spent gated tool shows the upgrade card", await panel.isVisible("#locked"));
  await audit(panel, "side panel (upgrade card)");
  ok("no request when locked", !calls.some((c) => c.host === "mimir" && c.method === "POST"));
  ok("live price from ExtensionPay", (await panel.textContent("#locked-price")).includes("4.99"));
  const [payPage] = await Promise.all([ctx.waitForEvent("page", { timeout: 5000 }).catch(() => null), panel.click("#locked-upgrade")]);
  ok("Go Pro opens ExtensionPay checkout", payPage?.url().startsWith(`${EXTPAY}/extension/mimir/choose-plan`) ?? false, payPage?.url());
  await payPage?.close();
  await panel.click("#locked-back");
  ok("Back returns to the result", (await panel.isVisible("#workspace")) && (await panel.textContent("#result")).includes("answer"));

  await sw.evaluate(() => chrome.storage.local.set({ usage: {} }));
  mock.mimir = "403";
  await panel.click('.chip[data-tool="Summarize"]');
  await wait(800);
  ok("server 403 shows the upgrade card", await panel.isVisible("#locked"));
  mock.mimir = "stream";
  await panel.click("#locked-back");

  // Follow-up question with context
  calls.length = 0;
  await panel.fill("#ask-input", "What does ATP do?");
  await panel.press("#ask-input", "Enter");
  await wait(800);
  const ask = calls.find((c) => c.host === "mimir" && c.method === "POST");
  const askBody = ask && JSON.parse(ask.body);
  ok("follow-up sends question + page text", askBody?.action === "Enter Prompt" && askBody.text.includes("ATP") && askBody.text.includes("mitochondria"), JSON.stringify(askBody));

  // ExtensionPay paid user → Pro everywhere
  await sw.evaluate(() => chrome.storage.sync.set({ extensionpay_api_key: "test-key-1234567890" }));
  mock.extpayPaid = true;
  const pro = await panel.evaluate(() => chrome.runtime.sendMessage({ type: "verifyPro" }));
  ok("verifyPro asks ExtensionPay", pro?.pro === true && calls.some((c) => c.host === "extpay" && c.path.includes("api_key=test-key")), JSON.stringify(pro));
  await wait(500);
  ok("panel shows the Pro badge and unlocks chips", (await panel.isVisible("#pro-badge")) && (await panel.locator(".chip .lock").count()) === 0);
  calls.length = 0;
  await panel.click('.chip[data-tool="Turn Professional"]');
  await wait(800);
  ok("ExtensionPay key sent to the server", calls.find((c) => c.method === "POST")?.headers["x-mimir-extpay-key"] === "test-key-1234567890");

  // Open in editor → prompt editor shows the result
  const [editorPage] = await Promise.all([ctx.waitForEvent("page"), panel.click("#editor-btn")]);
  editorPage.on("pageerror", (e) => { if (!auditing && !isAxeEvalError(e)) pageErrors.push(`editor: ${e.message}`); });
  await editorPage.waitForLoadState();
  await wait(800);
  ok("result opens in the prompt editor", (await editorPage.textContent("#editor")).includes("answer"));
  await audit(editorPage, "prompt editor");
  await editorPage.evaluate(() => { document.getElementById("editor").innerText = "It's a big problem. We can't ignore it."; });
  await editorPage.click("#humanizeBtn");
  ok("humanizer runs in the editor", /cannot|It is/.test(await editorPage.textContent("#editor")));
  await shot(editorPage, "editor", { width: 1100, height: 760 });
  await editorPage.close();

  // Restricted page → friendly message
  const blank = await ctx.newPage();
  await blank.goto("chrome://version");
  const blankId = await sw.evaluate(async () => (await chrome.tabs.query({ url: "chrome://version/*" }))[0]?.id);
  await panel.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), blankId);
  await wait(1000);
  ok("restricted page explains itself", (await panel.textContent("#result")).includes("can't read this page"));
  await blank.close();

  // ---- popup -----------------------------------------------------------------
  mock.extpayPaid = false;
  await sw.evaluate(() => chrome.storage.local.set({ isProUser: false, usage: {} }));
  const popup = await ctx.newPage();
  popup.on("pageerror", (e) => { if (!auditing && !isAxeEvalError(e)) pageErrors.push(`popup: ${e.message}`); });
  calls.length = 0;
  await popup.goto(pageUrl("popup"));
  await wait(1200);
  ok("popup shows 12 tool tiles in 3 groups", (await popup.locator(".tile").count()) === 12 && (await popup.locator(".tool-group").count()) === 3);
  ok("popup marks Pro tools and shows the Pro banner on the free plan",
    (await popup.locator(".tile .pro-dot").count()) === 8 && await popup.isVisible("#proBanner") && (await popup.textContent("#planLabel")) === "Free plan");
  ok("popup page card explains pages Mimir can't read", (await popup.textContent("#pageTitle")).includes("can't read this page") && !(await popup.isVisible("#pageSummarize")));
  ok("popup upgrade dialog shows the price", (await popup.textContent("#mimir-upgrade-modal-price")).includes("4.99"));
  await audit(popup, "popup");
  await shot(popup, "popup", { width: 380, height: 600 });

  await popup.click("#openPalette");
  await popup.keyboard.type("Capital of France?");
  ok("search offers to ask Mimir", (await popup.textContent(".mimir-palette li[aria-selected='true']")).includes("Ask Mimir: Capital of France?"));
  await popup.keyboard.press("Enter");
  await wait(1000);
  ok("Blink answers in the popup", (await popup.textContent("#resultPopupText")).includes("JSON answer for Blink"));
  await popup.click("#resultCloseBtn");

  await popup.click("#enterPromptBtn");
  await popup.fill("#promptInput", "Which is a mammal?\nA. Shark\nB. Whale\nC. Trout");
  calls.length = 0;
  await popup.click("#generatePromptBtn").catch(() => {}); // the popup closes itself
  await wait(1500);
  const mcq = calls.find((c) => c.host === "mimir" && c.method === "POST");
  ok("Enter Prompt runs in the side panel as Answer MCQ", mcq && JSON.parse(mcq.body).action === "Answer MCQ", mcq?.body);

  const popup2 = await ctx.newPage();
  popup2.on("pageerror", (e) => { if (!auditing && !isAxeEvalError(e)) pageErrors.push(`popup: ${e.message}`); });
  await popup2.goto(pageUrl("popup"));
  await wait(800);
  await popup2.click("#openSettings");
  await wait(400);
  await popup2.selectOption("#themeSelector", "green");
  await wait(500);
  ok("theme change is saved", (await sw.evaluate(() => chrome.storage.local.get("theme"))).theme === "green");
  ok("popup uses the theme colour", (await popup2.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent-color").trim())) === "#407855");
  await popup2.click("#backToTools");
  await popup2.keyboard.press("Control+k");
  await popup2.keyboard.type("settings");
  await popup2.keyboard.press("Enter");
  await wait(400);
  ok("popup palette opens settings", await popup2.evaluate(() => document.getElementById("settingsView").classList.contains("active")));

  // ---- pick a tool first, then highlight text ------------------------------------
  {
    const pk = await ctx.newPage();
    pk.on("pageerror", (e) => { if (!auditing && !isAxeEvalError(e)) pageErrors.push(`pick panel: ${e.message}`); });
    await pk.goto(pageUrl("sidepanel"));
    await wait(500);
    await page.evaluate(() => getSelection().removeAllRanges());
    const started = await pk.evaluate((id) => chrome.runtime.sendMessage({ type: "pickText", tabId: id, action: "Summarize" }), tabId);
    await wait(500);
    ok("choosing a tool with nothing selected asks to highlight text", started?.mode === "pick" &&
      await page.evaluate(() => Boolean(document.getElementById("mimir-pick-host")?.shadowRoot)) && await pk.isVisible("#pick"),
      JSON.stringify(started));
    await audit(pk, "side panel (pick text)");
    calls.length = 0;
    await page.bringToFront();
    const picked = await page.evaluate(() => {
      const r = document.createRange();
      r.selectNodeContents(document.getElementById("t"));
      getSelection().removeAllRanges();
      getSelection().addRange(r);
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      return getSelection().toString().trim();
    });
    await wait(1500);
    const pickReq = calls.find((c) => c.host === "mimir" && c.method === "POST");
    const pickBody = pickReq && JSON.parse(pickReq.body);
    ok("the tool runs on the highlighted text", pickBody?.action === "Summarize" && pickBody?.text === picked, JSON.stringify(pickBody));
    ok("the pick banner goes away after picking", await page.evaluate(() => !document.getElementById("mimir-pick-host")));

    await page.evaluate(() => getSelection().removeAllRanges());
    await pk.evaluate((id) => chrome.runtime.sendMessage({ type: "pickText", tabId: id, action: "Summarize" }), tabId);
    await wait(500);
    await page.keyboard.press("Escape");
    await wait(500);
    ok("Esc cancels picking", await page.evaluate(() => !document.getElementById("mimir-pick-host")) &&
      (await pk.textContent("#result")).includes("Cancelled"));

    await pk.evaluate((id) => chrome.runtime.sendMessage({ type: "pickText", tabId: id, action: "Summarize" }), tabId);
    await wait(500);
    calls.length = 0;
    await pk.click("#pick-whole");
    await wait(1500);
    const wholeReq = calls.find((c) => c.host === "mimir" && c.method === "POST");
    ok("'Use the whole page' runs on the page text", Boolean(wholeReq) && JSON.parse(wholeReq.body).text.includes(picked) && // the test page is just that paragraph

      await page.evaluate(() => !document.getElementById("mimir-pick-host")));

    // Real clicks: a triple-click uses the whole paragraph, not the word from its double-click;
    // a too-short selection keeps the banner waiting; Definition takes a single short word.
    const startPick = (action) => pk.evaluate(([id, a]) => chrome.runtime.sendMessage({ type: "pickText", tabId: id, action: a }), [tabId, action]);
    const firstWordAt = async () => {
      const b = await page.locator("#t").boundingBox();
      return { x: b.x + 6, y: b.y + b.height / 2 };
    };
    await page.evaluate(() => getSelection().removeAllRanges());
    await startPick("Summarize");
    await wait(400);
    calls.length = 0;
    await page.bringToFront();
    await page.locator("#t").click({ clickCount: 3 });
    await wait(1500);
    const tripleReq = calls.find((c) => c.host === "mimir" && c.method === "POST");
    ok("a triple-click picks the whole paragraph", tripleReq && JSON.parse(tripleReq.body).text === picked, tripleReq?.body);

    await page.evaluate(() => getSelection().removeAllRanges());
    await startPick("Summarize");
    await wait(400);
    calls.length = 0;
    const word = await firstWordAt();
    await page.mouse.dblclick(word.x, word.y);
    await wait(1200);
    const hint = await page.evaluate(() => document.getElementById("mimir-pick-host")?.shadowRoot?.textContent ?? "");
    ok("a too-short selection keeps waiting and asks for more", hint.includes("at least 10") && !calls.some((c) => c.host === "mimir" && c.method === "POST"), hint);
    await page.keyboard.press("Escape");
    await wait(300);

    await page.evaluate(() => getSelection().removeAllRanges());
    await startPick("Definition");
    await wait(400);
    calls.length = 0;
    await page.mouse.dblclick(word.x, word.y);
    await wait(1500);
    const defReq = calls.find((c) => c.host === "mimir" && c.method === "POST");
    const defBody = defReq && JSON.parse(defReq.body);
    ok("Definition works on a short word", defBody?.action === "Definition" && defBody?.text === "The", defReq?.body);
    await pk.close();
  }

  // ---- reset the theme and select the test paragraph for the next checks ---------
  await sw.evaluate(() => chrome.storage.local.set({ theme: "default" }));
  await page.bringToFront();
  await page.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById("t"));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  });


  // ======================= Phase 3 ==========================================
  // A real window has one side panel; close the earlier one so only one page handles jobs.
  await panel.close();
  await sw.evaluate(() => chrome.storage.local.set({ isProUser: false, usage: {}, engine: "auto" }));
  mock.extpayPaid = false;
  mock.mimir = "stream";
  const p3 = await ctx.newPage();
  p3.on("pageerror", (e) => { if (!auditing && !isAxeEvalError(e)) pageErrors.push(`panel3: ${e.message}`); });
  await p3.goto(pageUrl("sidepanel"));
  // Chrome throttles hidden tabs; a real side panel is visible while in use.
  await p3.bringToFront();
  await wait(500);

  // ---- history: results are saved, searchable, reopenable, deletable
  await p3.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), tabId);
  await waitUntil(p3, () => document.getElementById("result").textContent.includes("answer"), 8000);
  ok("result shows where it ran (Cloud badge)", (await p3.textContent("#engine-badge")).trim() === "Cloud");
  await p3.click("#history-btn");
  await wait(400);
  const historyCount = await p3.locator("#history-list li").count();
  ok("history lists saved results", historyCount >= 1, String(historyCount));
  await audit(p3, "history view");
  await shot(p3, "history", { width: 380, height: 640 });
  await p3.fill("#history-search", "zzz-no-such-thing");
  await wait(200);
  ok("history search filters", (await p3.locator("#history-list li").count()) === 0 && (await p3.isVisible("#history-empty")));
  await p3.fill("#history-search", "Cells");
  await wait(200);
  ok("history search finds by page title", (await p3.locator("#history-list li").count()) >= 1);
  await p3.locator("#history-list .history-open").first().click();
  await wait(300);
  // The first match is the newest saved entry; opening it should show exactly what it saved.
  const openedEntry = await sw.evaluate(() => chrome.storage.local.get("history").then((r) => r.history.find((e) => (e.source?.title ?? "").includes("Cells"))));
  const shown = (await p3.textContent("#result")).replace(/\s+/g, " ").trim();
  ok("opening a history entry restores the result", (await p3.isVisible("#workspace")) && Boolean(openedEntry?.result) &&
    shown.includes(openedEntry.result.replace(/[#*_`>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40)),
    JSON.stringify({ shown: shown.slice(0, 60), saved: openedEntry?.result?.slice(0, 60) }));
  await p3.click("#history-btn");
  await p3.fill("#history-search", "");
  await wait(200);
  const before = await p3.locator("#history-list li").count();
  await p3.locator("#history-list .history-delete").first().click();
  await wait(300);
  ok("deleting a history entry removes it", (await p3.locator("#history-list li").count()) === before - 1);
  await p3.click("#history-btn");

  // ---- export: Markdown download
  await p3.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), tabId);
  await waitUntil(p3, () => document.getElementById("result").textContent.includes("answer"), 8000);
  await p3.click("#export summary");
  const [mdDownload] = await Promise.all([p3.waitForEvent("download", { timeout: 5000 }).catch(() => null), p3.click("#export-md")]);
  const mdText = mdDownload ? readFileSync(await mdDownload.path(), "utf8") : "";
  ok("exports the result as Markdown", mdText.startsWith("# Summarize") && mdText.includes("Cells 101") && mdText.includes("**Bold** answer"), mdText.slice(0, 200));

  // ---- chat with the page (cloud), multi-turn
  await p3.bringToFront();
  calls.length = 0;
  await p3.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Chat" }), tabId);
  await wait(800);
  ok("Chat opens a conversation view", (await p3.isVisible("#chat-hint")) && !(await p3.isVisible("#result-card")));
  await p3.fill("#ask-input", "What makes ATP?");
  await p3.press("#ask-input", "Enter");
  await waitUntil(p3, () => document.querySelectorAll("#thread .msg.assistant").length === 1 && !document.querySelector("#thread .streaming"), 8000);
  const chatReq = calls.find((c) => c.host === "mimir" && c.method === "POST");
  const chatBody = chatReq && JSON.parse(chatReq.body);
  ok("chat question goes with the page content", chatBody?.action === "Enter Prompt" && chatBody.text.includes("What makes ATP?") && chatBody.text.includes("mitochondria"), JSON.stringify(chatBody)?.slice(0, 300));
  ok("chat answer appears in the thread", (await p3.locator("#thread .msg.assistant").count()) === 1);
  await audit(p3, "chat view");
  // Second question: free use of Enter Prompt is spent → upgrade card; as Pro it continues with history
  await sw.evaluate(() => chrome.storage.local.set({ isProUser: true }));
  await wait(300);
  calls.length = 0;
  await p3.fill("#ask-input", "And where is it found?");
  await p3.press("#ask-input", "Enter");
  await waitUntil(p3, () => document.querySelectorAll("#thread .msg.assistant").length === 2 && !document.querySelector("#thread .streaming"), 8000);
  const chat2 = calls.find((c) => c.host === "mimir" && c.method === "POST");
  ok("follow-up includes the conversation so far", chat2 && JSON.parse(chat2.body).text.includes("Conversation so far") && JSON.parse(chat2.body).text.includes("What makes ATP?"),
    JSON.stringify({ body: chat2?.body?.slice(0, 300), thread: await p3.textContent("#thread"), section: await p3.evaluate(() => [...document.querySelectorAll("main > section")].filter((x) => !x.hidden).map((x) => x.id)) }));
  await sw.evaluate(() => chrome.storage.local.set({ isProUser: false, usage: {} }));

  // ---- flashcards → Anki
  await sw.evaluate(() => chrome.storage.local.set({ isProUser: true }));
  await p3.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Flashcard Generator" }), tabId);
  await waitUntil(p3, () => document.getElementById("result").textContent.includes("mitochondrion"), 8000);
  await p3.click("#export summary");
  ok("Anki export offered for flashcards", await p3.isVisible("#export-anki"));
  const [ankiDownload] = await Promise.all([p3.waitForEvent("download", { timeout: 5000 }).catch(() => null), p3.click("#export-anki")]);
  const ankiText = ankiDownload ? readFileSync(await ankiDownload.path(), "utf8") : "";
  ok("Anki file is tab-separated cards", ankiText === "#separator:tab\n#html:true\nWhat is ATP?\tThe cell's energy currency\nWhich organelle makes it?\tThe mitochondrion\n", JSON.stringify(ankiText));
  await sw.evaluate(() => chrome.storage.local.set({ isProUser: false, usage: {} }));

  // ---- on-device AI (Chrome's built-in model faked in this page)
  await p3.close();
  const device = await ctx.newPage();
  device.on("pageerror", (e) => { if (!auditing && !isAxeEvalError(e)) pageErrors.push(`device: ${e.message}`); });
  await device.addInitScript(() => {
    async function* stream(...parts) { for (const p of parts) yield p; }
    const ok = { availability: async () => "available" };
    self.Summarizer = { ...ok, create: async () => ({ summarizeStreaming: () => stream("- On-device ", "summary"), destroy() {} }) };
    self.LanguageModel = { ...ok, create: async () => ({ promptStreaming: () => stream("On-device ", "chat answer"), destroy() {} }) };
    self.LanguageDetector = { ...ok, create: async () => ({ detect: async () => [{ detectedLanguage: "en", confidence: 0.99 }], destroy() {} }) };
  });
  await device.goto(pageUrl("sidepanel"));
  await device.bringToFront();
  await wait(500);
  ok("side panel reports on-device AI as ready", (await device.textContent("#device-status-text")).includes("ready"));
  calls.length = 0;
  await device.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), tabId);
  await waitUntil(device, () => document.getElementById("result").textContent.includes("On-device summary"), 8000);
  ok("Summarize runs on-device", (await device.textContent("#result")).includes("On-device summary") && (await device.textContent("#engine-badge")).includes("On this device"));
  ok("on-device run sends nothing to the server", !calls.some((c) => c.host === "mimir" && c.method === "POST"));
  await device.fill("#ask-input", "Is this private?");
  await device.press("#ask-input", "Enter");
  await waitUntil(device, () => document.querySelector("#thread .msg.assistant")?.textContent.includes("chat answer"), 8000);
  ok("page chat runs on-device for free", (await device.textContent("#thread")).includes("On-device chat answer") && !calls.some((c) => c.host === "mimir" && c.method === "POST"));
  const deviceEntry = await sw.evaluate(() => chrome.storage.local.get("history").then((r) => r.history?.[0]));
  ok("history records the on-device engine", deviceEntry?.engine === "device", JSON.stringify(deviceEntry)?.slice(0, 200));
  await device.close();
  const p3b = await ctx.newPage();
  p3b.on("pageerror", (e) => { if (!auditing && !isAxeEvalError(e)) pageErrors.push(`panel3b: ${e.message}`); });
  await p3b.goto(pageUrl("sidepanel"));
  await p3b.bringToFront();
  await wait(500);

  // ---- device-only mode without a model: never falls back to the cloud
  await sw.evaluate(() => chrome.storage.local.set({ engine: "device" }));
  calls.length = 0;
  await p3b.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), tabId);
  await wait(1200);
  // This Chromium ships the built-in AI APIs but not the model, so it reports "downloadable".
  const deviceOnlyText = await p3b.textContent("#result");
  ok("device-only mode explains instead of using the cloud", /isn't available|hasn't been downloaded/.test(deviceOnlyText) && !calls.some((c) => c.host === "mimir" && c.method === "POST"), deviceOnlyText);
  ok("device-only mode offers the download when possible", !deviceOnlyText.includes("hasn't been downloaded") || (await p3b.isVisible("#device-retry")));
  await sw.evaluate(() => chrome.storage.local.set({ engine: "auto" }));

  // ---- rewrite in a text box (in place, undoable)
  const compose = await ctx.newPage();
  await compose.goto(`${TEST_SITE}/editor`);
  await compose.evaluate(() => {
    const ta = document.getElementById("msg");
    ta.focus();
    ta.setSelectionRange(0, ta.value.indexOf(","));
  });
  const composeTab = await sw.evaluate(async (site) => (await chrome.tabs.query({ url: `${site}/editor` }))[0].id, TEST_SITE);
  const rewrite = await p3b.evaluate((id) => chrome.runtime.sendMessage({ type: "rewrite", tabId: id, style: "professional" }), composeTab);
  await wait(300);
  const rewritten = await compose.inputValue("#msg");
  ok("rewrite replaces the selection in place", rewrite?.ok === true && rewritten === "I can't make it tomorrow., sorry", JSON.stringify({ rewrite, rewritten }));
  ok("rewrite shows a confirmation toast", await compose.evaluate(() => Boolean(document.getElementById("mimir-toast-host")?.shadowRoot?.textContent.includes("Rewritten"))));
  await compose.focus("#msg");
  await compose.keyboard.press("Control+z");
  ok("Ctrl+Z undoes the rewrite", (await compose.inputValue("#msg")) === "hey i cant come tmrw, sorry", await compose.inputValue("#msg"));
  const second = await p3b.evaluate((id) => chrome.runtime.sendMessage({ type: "rewrite", tabId: id, style: "shorter" }), composeTab);
  ok("rewrite's free use is limited to once a day", second?.ok === false && (await compose.evaluate(() => document.getElementById("mimir-toast-host")?.shadowRoot?.textContent ?? "")).includes("free run"));
  await compose.close();
  await sw.evaluate(() => chrome.storage.local.set({ usage: {} }));

  // ---- YouTube: summarize the captions, not the page chrome
  const yt = await ctx.newPage();
  await yt.goto("https://www.youtube.com/watch?v=test");
  const ytTab = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://www.youtube.com/*" }))[0].id);
  calls.length = 0;
  await p3b.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), ytTab);
  await wait(1500);
  const ytReq = calls.find((c) => c.host === "mimir" && c.method === "POST");
  const ytBody = ytReq && JSON.parse(ytReq.body);
  ok("YouTube videos are summarized from captions", ytBody?.text === "Welcome to cell biology. Mitochondria make ATP." && calls.some((c) => c.host === "youtube" && c.path.includes("fmt=json3")), JSON.stringify(ytBody));
  ok("source shows it's a transcript", (await p3b.textContent("#source")).includes("Transcript: Cells explained"));
  await yt.close();

  // ---- YouTube: open the transcript panel when that's where the transcript is
  await yt.close().catch(() => {});
  const ytPanel = await ctx.newPage();
  await ytPanel.goto("https://www.youtube.com/watch?v=panel");
  const ytPanelTab = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://www.youtube.com/watch?v=panel" }))[0].id);
  calls.length = 0;
  await p3b.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), ytPanelTab);
  await wait(2500);
  const panelReq = calls.find((c) => c.host === "mimir" && c.method === "POST");
  ok("YouTube: opens 'Show transcript' and summarizes the transcript", panelReq && JSON.parse(panelReq.body).text === "Plants capture light. The Calvin cycle makes sugar.", panelReq?.body);
  ok("YouTube: the transcript panel is left open", await ytPanel.evaluate(() => document.querySelectorAll("ytd-transcript-segment-renderer").length === 2));
  const shownSelection = await ytPanel.evaluate(() => getSelection().toString());
  ok("YouTube: the whole transcript is selected on the page", shownSelection.includes("Plants capture light.") && shownSelection.includes("The Calvin cycle makes sugar."), shownSelection);
  ok("YouTube: the result appears in the side panel", (await p3b.textContent("#result")).includes("answer") && await p3b.isVisible("#workspace"));
  await ytPanel.close();

  // ---- YouTube: transcript opens but can't be read -> highlight it yourself
  const ytBroken = await ctx.newPage();
  await ytBroken.goto("https://www.youtube.com/watch?v=broken");
  const ytBrokenTab = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://www.youtube.com/watch?v=broken" }))[0].id);
  calls.length = 0;
  await p3b.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), ytBrokenTab);
  await wait(9500); // Mimir waits up to 8 seconds for the transcript to appear
  ok("YouTube: an unreadable transcript asks the user to highlight it", await p3b.isVisible("#pick") &&
    (await p3b.textContent("#pick-msg")).includes("couldn't read it") &&
    await ytBroken.evaluate(() => Boolean(document.getElementById("mimir-pick-host"))) &&
    !calls.some((c) => c.host === "mimir" && c.method === "POST"));
  await ytBroken.bringToFront();
  await ytBroken.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById("manual"));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  });
  await wait(1500);
  const manualReq = calls.find((c) => c.host === "mimir" && c.method === "POST");
  ok("…and summarizes what they highlight, without timestamps", manualReq && JSON.parse(manualReq.body).text === "Chloroplasts hold chlorophyll, which absorbs light energy.", manualReq?.body);
  await ytBroken.close();

  // ---- YouTube: no transcript -> say so, offer the title and description
  const ytNone = await ctx.newPage();
  await ytNone.goto("https://www.youtube.com/watch?v=none");
  const ytNoneTab = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://www.youtube.com/watch?v=none" }))[0].id);
  calls.length = 0;
  await p3b.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), ytNoneTab);
  await wait(2500);
  ok("YouTube without a transcript says so instead of summarizing the page", await p3b.isVisible("#notranscript") &&
    (await p3b.textContent("#notranscript-msg")).includes("Silent timelapse") && !calls.some((c) => c.host === "mimir" && c.method === "POST"));
  await audit(p3b, "side panel (no transcript)");
  await ytNone.bringToFront();
  await p3b.click("#notranscript-use");
  await wait(1500);
  const descReq = calls.find((c) => c.host === "mimir" && c.method === "POST");
  ok("…and can summarize the title and description instead", descReq && JSON.parse(descReq.body).text.includes("seed growing into a sunflower"), descReq?.body);
  await ytNone.close();

  // ---- popup settings for AI processing and history
  const settingsPopup = await ctx.newPage();
  settingsPopup.on("pageerror", (e) => { if (!auditing && !isAxeEvalError(e)) pageErrors.push(`popup3: ${e.message}`); });
  await settingsPopup.goto(pageUrl("popup"));
  await wait(600);
  await settingsPopup.click("#openSettings");
  await wait(300);
  await audit(settingsPopup, "popup settings");
  await shot(settingsPopup, "popup-settings", { width: 380, height: 640 });
  await settingsPopup.selectOption("#engineSelector", "cloud");
  await settingsPopup.uncheck("#historyToggle");
  await wait(300);
  const saved = await sw.evaluate(() => chrome.storage.local.get(["engine", "historyEnabled"]));
  ok("AI processing and history settings are saved", saved.engine === "cloud" && saved.historyEnabled === false, JSON.stringify(saved));

  // ---- Pro appearance: theme packs, custom colour, animations
  await sw.evaluate(() => chrome.storage.local.set({ isProUser: false }));
  await settingsPopup.reload();
  await wait(600);
  await settingsPopup.click("#openSettings");
  await wait(300);
  ok("free plan: Pro looks show a lock", await settingsPopup.isVisible('#packChoices label[data-pack="midnight"] .pro-lock'));
  await settingsPopup.click('#packChoices label[data-pack="midnight"]');
  await wait(300);
  ok("free plan: choosing a Pro pack opens the upgrade dialog instead",
    await settingsPopup.isVisible("#mimir-upgrade-modal") &&
    (await sw.evaluate(() => chrome.storage.local.get("themePack"))).themePack === undefined &&
    (await settingsPopup.evaluate(() => document.documentElement.dataset.pack)) === "classic");
  await settingsPopup.keyboard.press("Escape");

  await sw.evaluate(() => chrome.storage.local.set({ isProUser: true }));
  await wait(400);
  ok("Pro: the locks go away", !(await settingsPopup.isVisible('#packChoices label[data-pack="midnight"] .pro-lock')));
  ok("Pro: animations are on by default", (await settingsPopup.evaluate(() => document.documentElement.dataset.motion)) === "on");
  await settingsPopup.click('#packChoices label[data-pack="midnight"]');
  await wait(400);
  ok("Pro: a theme pack restyles the popup", await settingsPopup.evaluate(() =>
    document.documentElement.dataset.pack === "midnight" && document.documentElement.style.getPropertyValue("--bg") === "#0b1020"));
  const packPanel = await ctx.newPage();
  await packPanel.goto(pageUrl("sidepanel"));
  await wait(600);
  ok("Pro: …and the side panel", (await packPanel.evaluate(() => document.documentElement.dataset.pack)) === "midnight");
  ok("Pro: the pack's own logo is used", (await settingsPopup.getAttribute("#brandLogo", "src")).endsWith("/icons/pack-midnight-48.png") &&
    (await packPanel.getAttribute("#brand-logo", "src")).endsWith("/icons/pack-midnight-48.png"));
  await settingsPopup.click("#backToTools");
  await wait(200);
  ok("Pro: tool icons take the pack's colour", (await settingsPopup.evaluate(() => getComputedStyle(document.querySelector(".tile svg")).color)) === "rgb(157, 184, 255)");
  await settingsPopup.click("#openSettings");
  await wait(200);
  ok("Pro: the side panel's Mimir name and Pro badge take the pack's colours", await packPanel.evaluate(() =>
    getComputedStyle(document.querySelector(".brand")).color === "rgb(157, 184, 255)" &&
    getComputedStyle(document.getElementById("pro-badge")).backgroundColor === "rgb(157, 184, 255)"));
  ok("Pro: the Theme color setting defers to the pack", await settingsPopup.evaluate(() =>
    document.getElementById("themeSelector").disabled && !document.getElementById("themeColorNote").hidden));
  ok("Pro: the picker shows each pack's icon", (await settingsPopup.getAttribute('#packChoices label[data-pack="forest"] .pack-mark', "src")).endsWith("/icons/pack-forest-32.png"));
  await settingsPopup.evaluate(() => {
    const input = document.getElementById("customAccent");
    input.value = "#ff66aa";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await wait(500);
  ok("Pro: a custom colour is saved and redraws the logo",
    (await sw.evaluate(() => chrome.storage.local.get("customAccent"))).customAccent === "#ff66aa" &&
    (await settingsPopup.getAttribute("#brandLogo", "src")).startsWith("data:image/png") &&
    (await packPanel.getAttribute("#brand-logo", "src")).startsWith("data:image/png"));
  await settingsPopup.click("#motionToggle");
  await wait(300);
  ok("Pro: animations can be turned off", (await settingsPopup.evaluate(() => document.documentElement.dataset.motion)) === "off");
  await sw.evaluate(() => chrome.storage.local.remove("customAccent")); // show the packs' own colours below
  await wait(300);

  await settingsPopup.bringToFront();
  await settingsPopup.click('#packChoices label[data-pack="parchment"]');
  await wait(400);
  await audit(settingsPopup, "popup settings (Parchment, custom colour)");
  await settingsPopup.bringToFront();
  await shot(settingsPopup, "popup-settings-parchment", { width: 380, height: 900 });
  await settingsPopup.click("#backToTools");
  await wait(200);
  await audit(settingsPopup, "popup (Parchment)");
  const tileHeight = await settingsPopup.evaluate(() => document.querySelector(".tile").getBoundingClientRect().height);
  const fits = await settingsPopup.evaluate(() => {
    const nav = document.querySelector(".bottom-nav").getBoundingClientRect();
    const lastTile = [...document.querySelectorAll(".tile")].at(-1).getBoundingClientRect();
    return lastTile.bottom <= nav.top && !document.getElementById("proBanner").checkVisibility();
  });
  ok("Pro: larger tool tiles fill the space the Go Pro banner left, without scrolling", tileHeight >= 88 && fits, String(tileHeight));
  await settingsPopup.bringToFront();
  await shot(settingsPopup, "popup-parchment", { width: 380, height: 600 });
  await audit(packPanel, "side panel (Parchment)");
  await packPanel.bringToFront();
  await shot(packPanel, "sidepanel-parchment", { width: 380, height: 640 });
  await sw.evaluate(() => chrome.storage.local.set({ themePack: "midnight" }));
  await wait(300);
  await settingsPopup.bringToFront();
  await shot(settingsPopup, "popup-midnight", { width: 380, height: 600 });
  await packPanel.close();
  await sw.evaluate(() => chrome.storage.local.remove(["themePack", "customAccent", "animations"]));
  await sw.evaluate(() => chrome.storage.local.set({ isProUser: false }));
  const countBefore = (await sw.evaluate(() => chrome.storage.local.get("history"))).history.length;
  await p3b.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), tabId);
  await wait(1200);
  ok("nothing is saved while history is off", (await sw.evaluate(() => chrome.storage.local.get("history"))).history.length === countBefore);
  await settingsPopup.evaluate(() => chrome.storage.local.set({ engine: "auto", historyEnabled: true }));
  await settingsPopup.close();


  // ======================= Skills, PDFs, study aids ==========================
  ok("PDF access is optional, not requested at install", JSON.stringify(shipped.optional_host_permissions) === JSON.stringify(["https://*/*", "http://*/*"]) && !shipped.host_permissions.includes("https://*/*"));
  await sw.evaluate(() => chrome.storage.local.set({ isProUser: false, usage: {}, engine: "auto", historyEnabled: true }));
  await p3b.close(); // one side panel at a time, as in a real window
  const sk = await ctx.newPage();
  sk.on("pageerror", (e) => { if (!auditing && !isAxeEvalError(e)) pageErrors.push(`skills: ${e.message}`); });
  await sk.goto(pageUrl("sidepanel"));
  await sk.bringToFront();
  await wait(500);
  await sk.click("#skills-btn");
  await wait(300);
  ok("skills view offers starter examples", (await sk.locator("#skill-example-buttons .chip").count()) === 3);
  await audit(sk, "skills view");
  await sk.locator("#skill-example-buttons .chip").first().click();
  ok("example fills the form", (await sk.inputValue("#skill-name")) === "Study notes");
  await audit(sk, "skill form");
  await shot(sk, "skills", { width: 380, height: 640 });
  await sk.fill("#skill-name", "");
  await sk.click('#skill-form button[type="submit"]');
  ok("skill form validates the name", (await sk.textContent("#skill-error")).includes("name"));
  await sk.fill("#skill-name", "Study notes");
  await sk.click('#skill-form button[type="submit"]');
  await wait(400);
  ok("saved skill appears in the list", (await sk.locator("#skills-list li").count()) === 1 && (await sk.isHidden("#skill-form")));
  const skillMenu = await sw.evaluate(() => new Promise((r) => chrome.contextMenus.update("skills", {}, () => r(!chrome.runtime.lastError))));
  ok("skills appear in the right-click menu", skillMenu === true);

  const skillId = await sw.evaluate(() => chrome.storage.local.get("skills").then((r) => r.skills[0].id));
  calls.length = 0;
  await sk.evaluate(([id, sid]) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Custom", skillId: sid }), [tabId, skillId]);
  await waitUntil(sk, () => document.getElementById("result").textContent.includes("answer"), 10000);
  const skillReq = calls.find((c) => c.host === "mimir" && c.method === "POST");
  const skillBody = skillReq && JSON.parse(skillReq.body);
  ok("skill runs with its instructions", skillBody?.action === "Custom" && skillBody.instructions.startsWith("Turn this into concise study notes") && skillBody.text.includes("mitochondria"), JSON.stringify(skillBody)?.slice(0, 200));
  ok("result is titled with the skill's name", (await sk.textContent("#result-title")) === "Study notes");
  ok("skill chip appears under results", (await sk.locator(".chip.skill").count()) === 1);
  await sk.keyboard.press("Control+k");
  await sk.keyboard.type("study");
  ok("skills are in the command palette", (await sk.locator(".mimir-palette li[role=option]").count()) >= 1 && (await sk.textContent(".mimir-palette")).includes("Study notes"));
  await sk.keyboard.press("Escape");
  const skillEntry = await sw.evaluate(() => chrome.storage.local.get("history").then((r) => r.history[0]));
  ok("history remembers which skill ran", skillEntry?.skill?.name === "Study notes");

  await sk.close();

  ok("no page errors", pageErrors.length === 0, JSON.stringify(pageErrors));
} finally {
  await ctx.close();
}

// ---- Spanish UI ----------------------------------------------------------------
try {
  const es = await launch(path.join(work, "profile-es"), ["--lang=es"]);
  let [esWorker] = es.serviceWorkers();
  if (!esWorker) esWorker = await es.waitForEvent("serviceworker");
  const esPopup = await es.newPage();
  await esPopup.goto(`chrome-extension://${new URL(esWorker.url()).host}/popup.html`);
  await wait(800);
  const settingsLabel = await esPopup.getAttribute("#openSettings", "aria-label");
  const firstTool = (await esPopup.locator(".tile span").first().textContent())?.trim();
  ok("Spanish locale translates the popup", settingsLabel === "Ajustes" && firstTool === "Resumir", JSON.stringify({ settingsLabel, firstTool }));
  await es.close();
} catch (err) {
  ok("Spanish locale translates the popup", false, String(err));
}
console.log(results.join("\n"));

const failed = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
