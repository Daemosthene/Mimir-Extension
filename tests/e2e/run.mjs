// End-to-end test of the built extension in Chromium (Playwright).
// - Builds with WXT into a temp folder (never touches dist/).
// - Mocks the Mimir server and extensionpay.com: nothing leaves the machine.
// - activeTab can't be granted without a real right-click, so the test copy's
//   manifest gets a host permission for the fake test site instead.
//
// Usage: npm run test:e2e   (set CHROME_EXE to use a specific Chromium build)
import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1"; // route() the service worker too

const SERVER = "https://mimir-server-daemosthene-mimir-extension.vercel.app";
const EXTPAY = "https://extensionpay.com";
const TEST_SITE = "https://example.test";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const ok = (name, cond, extra = "") => {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : `  ${extra}`}`);
};

// ---- build -----------------------------------------------------------------
const work = mkdtempSync(path.join(tmpdir(), "mimir-e2e-"));
execSync("npx wxt build", { stdio: "inherit", env: { ...process.env, WXT_OUT_DIR: path.join(work, "out") } });
const EXT = path.join(work, "out", "chrome-mv3");
const manifestPath = path.join(EXT, "manifest.json");
const shipped = JSON.parse(readFileSync(manifestPath, "utf8"));
writeFileSync(manifestPath, JSON.stringify({ ...shipped, host_permissions: [...shipped.host_permissions, `${TEST_SITE}/*`] }));

// ---- browser + mocks -------------------------------------------------------
const ctx = await chromium.launchPersistentContext(path.join(work, "profile"), {
  ...(process.env.CHROME_EXE ? { executablePath: process.env.CHROME_EXE } : { channel: "chromium" }),
  headless: true,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`]
});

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
await ctx.route(`${TEST_SITE}/**`, (r) => r.fulfill({
  status: 200, contentType: "text/html",
  body: "<html><head><title>Cells 101</title></head><body><p id=t>The mitochondria is the powerhouse of the cell.</p></body></html>"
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
  panel.on("pageerror", (e) => pageErrors.push(`panel: ${e.message}`));
  await panel.goto(pageUrl("sidepanel"));
  calls.length = 0;
  await panel.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), tabId);
  await panel.waitForFunction(() => document.getElementById("result").textContent.includes("answer"), null, { timeout: 8000 }).catch(() => {});
  const html = await panel.evaluate(() => document.getElementById("result").innerHTML);
  ok("panel streams and renders the result", html.includes("<strong>Bold</strong>") && html.includes("Streamed"), html);
  ok("model HTML is escaped", !html.includes("<img"));
  const req1 = calls.find((c) => c.host === "mimir" && c.method === "POST");
  const body1 = req1 && JSON.parse(req1.body);
  ok("request uses the selection and streams", body1?.text.includes("mitochondria") && body1.stream === true && body1.action === "Summarize", JSON.stringify(body1));
  ok("install header sent", /^[0-9a-f-]{36}$/.test(req1?.headers["x-mimir-install"] ?? ""));
  ok("source link shows page title", (await panel.textContent("#source")).includes("Cells 101"));
  ok("eight tool chips", (await panel.locator(".chip").count()) === 8);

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
  editorPage.on("pageerror", (e) => pageErrors.push(`editor: ${e.message}`));
  await editorPage.waitForLoadState();
  await wait(800);
  ok("result opens in the prompt editor", (await editorPage.textContent("#editor")).includes("answer"));
  await editorPage.evaluate(() => { document.getElementById("editor").innerText = "It's a big problem. We can't ignore it."; });
  await editorPage.click("#humanizeBtn");
  ok("humanizer runs in the editor", /cannot|It is/.test(await editorPage.textContent("#editor")));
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
  popup.on("pageerror", (e) => pageErrors.push(`popup: ${e.message}`));
  calls.length = 0;
  await popup.goto(pageUrl("popup"));
  await wait(1200);
  ok("popup lists 11 tools", (await popup.locator(".action-button").count()) === 11);
  ok("popup upgrade dialog shows the price", (await popup.textContent("#mimir-upgrade-modal-price")).includes("4.99"));

  await popup.fill("#blinkSearch", "Capital of France?");
  await popup.press("#blinkSearch", "Enter");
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
  popup2.on("pageerror", (e) => pageErrors.push(`popup: ${e.message}`));
  await popup2.goto(pageUrl("popup"));
  await wait(800);
  await popup2.click("#openSettings");
  await wait(400);
  await popup2.selectOption("#themeSelector", "green");
  await wait(500);
  ok("theme change is saved", (await sw.evaluate(() => chrome.storage.local.get("theme"))).theme === "green");
  ok("popup uses the theme colour", (await popup2.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent-color").trim())) === "#407855");

  ok("no page errors", pageErrors.length === 0, JSON.stringify(pageErrors));
} finally {
  console.log(results.join("\n"));
  await ctx.close();
}

const failed = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
