// Chrome Web Store artwork from the real extension.
// Builds Mimir, runs it in Chromium against sample pages (a server stand-in returns sample
// answers, so nothing is sent anywhere), screenshots the real UI, and lays the shots out
// into the store's sizes. Output: store/*.png
//
// Usage: node scripts/store-art.mjs   (set CHROME_EXE to use a specific Chromium build)
import { execSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..");
const OUT = path.join(ROOT, "store");
const SERVER = "https://mimir-server-daemosthene-mimir-extension.vercel.app";
const SITE = "https://learn.example.edu";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

// ---- build a copy that may read the sample site ---------------------------------
const work = mkdtempSync(path.join(tmpdir(), "mimir-art-"));
execSync("npx wxt build", { cwd: ROOT, stdio: "ignore", env: { ...process.env, WXT_OUT_DIR: path.join(work, "out") } });
const EXT = path.join(work, "out", "chrome-mv3");
const mf = JSON.parse(readFileSync(path.join(EXT, "manifest.json"), "utf8"));
mf.host_permissions.push(`${SITE}/*`, "https://www.youtube.com/*");
writeFileSync(path.join(EXT, "manifest.json"), JSON.stringify(mf));

const ctx = await chromium.launchPersistentContext(path.join(work, "profile"), {
  ...(process.env.CHROME_EXE ? { executablePath: process.env.CHROME_EXE } : { channel: "chromium" }),
  headless: true,
  deviceScaleFactor: 2,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--lang=en-US"]
});
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
let paid = false;

// ---- sample answers (what Mimir typically returns) -------------------------------
const SAMPLE = {
  Summarize: `**Photosynthesis in two stages**

- **Light-dependent reactions** (thylakoid membranes): chlorophyll absorbs light, water is split, and oxygen is released. The energy is stored as ATP and NADPH.
- **Calvin cycle** (stroma): ATP and NADPH power the fixing of carbon dioxide into glucose.
- **Limiting factors:** light intensity, carbon dioxide level and temperature set how fast it runs.

**Why it matters:** it produces the oxygen we breathe and the sugars at the base of almost every food chain.`,
  "Flashcard Generator": `What does the transcript say photosynthesis needs?\tLight, water and carbon dioxide
Where do the light-dependent reactions happen?\tIn the thylakoid membranes of the chloroplast
What does the Calvin cycle produce?\tGlucose, using the energy stored in ATP and NADPH
Why is oxygen released?\tWater molecules are split during the light reactions`,
  "Explain Like I'm 5": `Plants are like tiny chefs. They take sunlight, water and air, and cook them into sugar to eat. While they cook, they let out oxygen, which is the air we need to breathe.`
};

await ctx.route(`${SERVER}/**`, (route) => {
  const req = route.request();
  if (req.method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors });
  if (req.url().includes("verify-subscription")) {
    return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ pro: paid, reason: paid ? "extpay" : "no_account", status: paid ? "active" : "none" }) });
  }
  const body = JSON.parse(req.postData() || "{}");
  const text = SAMPLE[body.action] ?? SAMPLE.Summarize;
  if (body.stream) return route.fulfill({ status: 200, headers: cors, contentType: "text/plain; charset=utf-8", body: text });
  return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ result: text }) });
});
await ctx.route("https://extensionpay.com/**", (route) => {
  const url = new URL(route.request().url());
  const json = (d) => route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(d) });
  if (url.pathname.endsWith("/api/new-key")) return json("storeartkey-1234567");
  if (url.pathname.endsWith("/api/v2/current-plans")) return json([{ unitAmountCents: 499, currency: "usd", interval: "month", intervalCount: 1 }]);
  if (url.pathname.endsWith("/api/v2/user")) return json({ paid, paidAt: paid ? "2026-11-29T00:00:00Z" : null, installedAt: "2026-11-01T00:00:00Z" });
  return route.fulfill({ status: 200, contentType: "text/html", body: "<html></html>" });
});

// ---- sample pages ------------------------------------------------------------------
const ARTICLE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>How photosynthesis works</title>
<style>
  body { margin: 0; font: 18px/1.7 Georgia, "Times New Roman", serif; color: #1f2328; background: #fff; }
  header { padding: 18px 56px; border-bottom: 1px solid #e6e6e6; font: 600 15px system-ui, sans-serif; color: #2f6f4f; }
  main { max-width: 720px; margin: 0 auto; padding: 40px 56px 80px; }
  .kicker { font: 600 13px system-ui, sans-serif; letter-spacing: .08em; text-transform: uppercase; color: #6b7280; }
  h1 { font-size: 40px; line-height: 1.15; margin: 8px 0 24px; }
  p { margin: 0 0 20px; }
</style></head><body>
<header>Open Biology · Unit 4</header>
<main>
<div class="kicker">Plant biology</div>
<h1>How photosynthesis works</h1>
<p>Photosynthesis is the process plants, algae and some bacteria use to turn light into chemical energy. It takes in water and carbon dioxide and gives out glucose and oxygen.</p>
<p id="t">It happens in two stages. In the light-dependent reactions, chlorophyll in the thylakoid membranes absorbs light and splits water, releasing oxygen and storing energy as ATP and NADPH. In the Calvin cycle, which runs in the stroma, that energy is used to fix carbon dioxide into glucose.</p>
<p>How fast photosynthesis runs depends on light intensity, the amount of carbon dioxide available and the temperature. When one of these is in short supply, it becomes the limiting factor.</p>
<p>Because it produces the oxygen most living things depend on, and the sugars at the base of nearly every food chain, photosynthesis is often called the foundation of life on Earth.</p>
</main></body></html>`;
await ctx.route(`${SITE}/**`, (r) => r.fulfill({ status: 200, contentType: "text/html", body: ARTICLE }));
await ctx.route("https://www.youtube.com/**", (r) => r.fulfill({
  status: 200, contentType: "text/html",
  body: `<html lang="en"><head><title>Photosynthesis explained - YouTube</title></head><body>
<ytd-watch-metadata><div id="description"><ytd-video-description-transcript-section-renderer><button>Show transcript</button></ytd-video-description-transcript-section-renderer></div></ytd-watch-metadata>
<div id="panel"></div>
<script>document.querySelector("button").addEventListener("click", () => {
  document.getElementById("panel").innerHTML = ["Plants need light, water and carbon dioxide.", "The light reactions happen in the thylakoids.", "The Calvin cycle builds glucose.", "Oxygen comes from splitting water."]
    .map((t, i) => '<ytd-transcript-segment-renderer><div class="segment-timestamp">0:0' + i + '</div><div class="segment-text">' + t + '</div></ytd-transcript-segment-renderer>').join("");
});</script></body></html>`
}));

let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent("serviceworker");
const ID = new URL(sw.url()).host;
const page = (p) => `chrome-extension://${ID}/${p}.html`;
await sw.evaluate(() => chrome.storage.local.set({ engine: "cloud", isProUser: false, usage: {} }));
for (const p of ctx.pages()) if (p.url().includes("welcome")) await p.close();

async function shot(p, file, size) {
  await p.setViewportSize(size);
  await p.bringToFront();
  await wait(400);
  const target = path.join(work, file);
  await p.screenshot({ path: target });
  return `data:image/png;base64,${readFileSync(target).toString("base64")}`;
}
async function until(p, fn, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await p.evaluate(fn).catch(() => false)) return true;
    await wait(100);
  }
  return false;
}

// ---- 1. article + side panel summary ----------------------------------------------
const article = await ctx.newPage();
await article.goto(`${SITE}/biology/photosynthesis`);
const articleTab = await sw.evaluate(async (site) => (await chrome.tabs.query({ url: `${site}/*` }))[0].id, SITE);
await article.evaluate(() => {
  const r = document.createRange();
  r.selectNodeContents(document.getElementById("t"));
  getSelection().removeAllRanges();
  getSelection().addRange(r);
});
const panel = await ctx.newPage();
await panel.goto(page("sidepanel"));
await wait(500);
await panel.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), articleTab);
await until(panel, () => document.getElementById("result").textContent.includes("Calvin"));
await wait(600);
const imgArticle = await shot(article, "article.png", { width: 860, height: 760 });
const imgPanelSummary = await shot(panel, "panel-summary.png", { width: 400, height: 760 });

// ---- 2. popup (free plan), showing this article in its page card --------------------
const popup = await ctx.newPage();
await popup.goto(page("popup"));
await wait(700);
// The popup reads its own tab here; show the article in its card the way it appears over a real page.
const showArticleInCard = () => popup.evaluate(() => {
  const card = document.getElementById("pageCard");
  card.dataset.kind = "web";
  document.getElementById("pageTitle").textContent = "How photosynthesis works";
  document.getElementById("pageMeta").textContent = "learn.example.edu";
  document.getElementById("pageSummarize").hidden = false;
  document.getElementById("pageIcon").innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z"></path></svg>';
});
await showArticleInCard();
const imgPopup = await shot(popup, "popup.png", { width: 360, height: 600 });

// pick-a-tool banner on the article
await article.evaluate(() => getSelection().removeAllRanges());
await panel.evaluate((id) => chrome.runtime.sendMessage({ type: "pickText", tabId: id, action: "Explain Like I'm 5" }), articleTab);
await wait(800);
const imgArticlePick = await shot(article, "article-pick.png", { width: 860, height: 760 });
await article.keyboard.press("Escape");

// ---- 3. YouTube transcript -> flashcards ----------------------------------------------
const yt = await ctx.newPage();
await yt.goto("https://www.youtube.com/watch?v=store");
const ytTab = await sw.evaluate(async () => (await chrome.tabs.query({ url: "https://www.youtube.com/*" }))[0].id);
await panel.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Flashcard Generator" }), ytTab);
await until(panel, () => document.getElementById("result").textContent.includes("thylakoid"));
await wait(600);
const imgPanelCards = await shot(panel, "panel-cards.png", { width: 400, height: 760 });

// ---- 4. editor ---------------------------------------------------------------------
await sw.evaluate(() => chrome.storage.local.set({
  editorDraft: {
    savedAt: Date.now(),
    html: "<h1>Lab report: light and photosynthesis</h1><h2>Aim</h2><p>To find out how light intensity affects the rate of photosynthesis in pondweed.</p><h2>Method</h2><ol><li>Place the pondweed in water at 25 °C.</li><li>Move the lamp to 10, 20, 30 and 40 cm away.</li><li>Count the oxygen bubbles released in one minute at each distance.</li></ol><h2>Results</h2><p>The closer the lamp, the more bubbles: light intensity was the limiting factor until about 10 cm.</p>"
  }
}));
const editor = await ctx.newPage();
await editor.goto(page("prompt-editor"));
await wait(800);
const imgEditor = await shot(editor, "editor.png", { width: 1100, height: 700 });

// ---- 5. Pro looks --------------------------------------------------------------------
paid = true;
// A stand-in ExtensionPay account, so the extension's own Pro check agrees.
await sw.evaluate(() => chrome.storage.sync.set({ extensionpay_api_key: "storeart-key-1234567" }));
await sw.evaluate(() => chrome.runtime.sendMessage({ type: "verifyPro" }).catch(() => {}));
await sw.evaluate(() => chrome.storage.local.set({ isProUser: true, themePack: "midnight" }));
await popup.reload();
await wait(800);
await showArticleInCard();
const imgPopupMidnight = await shot(popup, "popup-midnight.png", { width: 360, height: 600 });
await popup.click("#openSettings");
await wait(300);
await popup.evaluate(() => document.getElementById("proLookTitle").scrollIntoView());
const imgSettings = await shot(popup, "settings-midnight.png", { width: 360, height: 600 });
await sw.evaluate(() => chrome.storage.local.set({ themePack: "parchment" }));
await wait(500);
await panel.evaluate((id) => chrome.runtime.sendMessage({ type: "runTool", tabId: id, action: "Summarize" }), articleTab);
await until(panel, () => document.getElementById("result").textContent.includes("Calvin"));
await wait(600);
const imgPanelParchment = await shot(panel, "panel-parchment.png", { width: 400, height: 760 });

// ---- layout ----------------------------------------------------------------------------
const icon = `data:image/png;base64,${readFileSync(path.join(ROOT, "public/icons/default-128.png")).toString("base64")}`;
const FONT = `Inter, "Segoe UI", system-ui, sans-serif`;
const base = `*{box-sizing:border-box} body{margin:0;font-family:${FONT};-webkit-font-smoothing:antialiased}
  .shadow{box-shadow:0 24px 60px rgba(0,0,0,.35);border-radius:14px;overflow:hidden}
  h1{margin:0;font-weight:800;letter-spacing:-.02em} p{margin:0}`;

const browserFrame = (img, w, h, pos = "top") => `<div class="shadow" style="width:${w}px;background:#fff">
  <div style="height:36px;background:#e9ecf1;display:flex;align-items:center;gap:7px;padding:0 14px">
    <span style="width:11px;height:11px;border-radius:50%;background:#f26d5f"></span><span style="width:11px;height:11px;border-radius:50%;background:#f6be4f"></span><span style="width:11px;height:11px;border-radius:50%;background:#5fc454"></span>
    <span style="margin-left:14px;flex:1;height:22px;border-radius:11px;background:#fff"></span></div>
  <img src="${img}" style="display:block;width:${w}px;height:${h}px;object-fit:cover;object-position:${pos}"></div>`;

function frame({ bg, fg = "#fff", sub = "rgba(255,255,255,.82)", title, text, body }) {
  return `<html><head><style>${base}</style></head><body style="width:1280px;height:800px;background:${bg};color:${fg};overflow:hidden">
  <div style="padding:52px 64px 0;display:flex;flex-direction:column;gap:12px">
    <div style="display:flex;align-items:center;gap:12px"><img src="${icon}" style="width:40px;height:40px"><span style="font-weight:800;font-size:22px">Mimir</span></div>
    <h1 style="font-size:46px;line-height:1.08">${title}</h1>
    <p style="font-size:21px;line-height:1.45;color:${sub};max-width:900px">${text}</p>
  </div>
  <div style="position:absolute;left:64px;right:64px;bottom:0;top:250px;display:flex;gap:28px;align-items:flex-start;justify-content:center">${body}</div>
</body></html>`;
}

const FEATURES = (items) => `<div style="width:520px;display:flex;flex-direction:column;gap:26px;padding-top:30px">${items.map(([h, t]) =>
  `<div style="display:flex;flex-direction:column;gap:6px"><span style="font-weight:700;font-size:24px">${h}</span><span style="font-size:18px;line-height:1.5;color:rgba(255,255,255,.82)">${t}</span></div>`).join("")}</div>`;
const PANEL = (img) => `<div class="shadow" style="width:380px;flex-shrink:0"><img src="${img}" style="display:block;width:380px"></div>`;
const POPUP = (img) => `<div class="shadow" style="width:340px;flex-shrink:0"><img src="${img}" style="display:block;width:340px"></div>`;

const shots = [
  ["screenshot-1-summary.png", frame({
    bg: "#16213d", title: "Understand anything you read",
    text: "Highlight a passage and Mimir summarizes it in Chrome's side panel, then answers follow-up questions about it.",
    body: browserFrame(imgArticle, 700, 520) + PANEL(imgPanelSummary)
  })],
  ["screenshot-2-tools.png", frame({
    bg: "#1b1c1f", title: "Pick a tool, then highlight the text",
    text: "Twelve study tools one click away: summarize, explain simply, define, translate, flashcards, practice questions and more.",
    body: POPUP(imgPopup) + browserFrame(imgArticlePick, 640, 520, "bottom")
  })],
  ["screenshot-3-youtube.png", frame({
    bg: "#3a1d1d", title: "Turn lectures into flashcards",
    text: "On YouTube, Mimir opens the video's transcript and works from what's actually said. Export the cards to Anki.",
    body: PANEL(imgPanelCards) + FEATURES([
      ["Opens the transcript for you", "Mimir opens the video's transcript and selects it, so you can see what it reads."],
      ["Works from what's said", "Summaries, explanations and cards come from the lecture, not the page around it."],
      ["Take it with you", "Export flashcards to Anki, or copy any result as Markdown."]
    ])
  })],
  ["screenshot-4-editor.png", frame({
    bg: "#1f3a2a", title: "Write with an outline and feedback",
    text: "The Mimir Editor gives you an outline and comments on your draft, rewrites a selection, and saves as you type.",
    body: `<div class="shadow" style="width:1000px"><img src="${imgEditor}" style="display:block;width:1000px"></div>`
  })],
  ["screenshot-5-pro.png", frame({
    bg: "#f4efe6", fg: "#2b2620", sub: "#4a4239", title: "Pro: unlimited tools, your own look",
    text: "Unlimited use of every tool, plus theme packs, a custom color and subtle animations.",
    body: POPUP(imgPopupMidnight) + POPUP(imgSettings) + PANEL(imgPanelParchment)
  })]
];

const layout = await ctx.newPage();
for (const [file, html] of shots) {
  await layout.setViewportSize({ width: 1280, height: 800 });
  await layout.setContent(html);
  await wait(300);
  await layout.screenshot({ path: path.join(OUT, file), scale: "css" });
  console.log("wrote", file);
}

// small promo tile 440x280
await layout.setViewportSize({ width: 440, height: 280 });
await layout.setContent(`<html><head><style>${base}</style></head><body style="width:440px;height:280px;background:#16213d;color:#fff;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;padding:34px 34px 30px">
  <div style="display:flex;align-items:center;gap:14px"><img src="${icon}" style="width:58px;height:58px"><span style="font-weight:800;font-size:38px;letter-spacing:-.02em">Mimir</span></div>
  <div style="display:flex;flex-direction:column;gap:8px"><h1 style="font-size:29px;line-height:1.12">Understand anything<br>you read online.</h1>
  <p style="font-size:15.5px;color:rgba(255,255,255,.82)">Summaries, explanations and flashcards in your side panel.</p></div></body></html>`);
await wait(200);
await layout.screenshot({ path: path.join(OUT, "promo-small-440x280.png"), scale: "css" });
console.log("wrote promo-small-440x280.png");

// marquee 1400x560
await layout.setViewportSize({ width: 1400, height: 560 });
await layout.setContent(`<html><head><style>${base}</style></head><body style="width:1400px;height:560px;background:#16213d;color:#fff;overflow:hidden;display:flex;align-items:center;gap:64px;padding:0 88px">
  <div style="flex:1;display:flex;flex-direction:column;gap:24px">
    <div style="display:flex;align-items:center;gap:16px"><img src="${icon}" style="width:64px;height:64px"><span style="font-weight:800;font-size:40px;letter-spacing:-.02em">Mimir</span></div>
    <h1 style="font-size:58px;line-height:1.05">Understand anything you read online.</h1>
    <p style="font-size:22px;line-height:1.45;color:rgba(255,255,255,.82);max-width:560px">Summaries, simple explanations, flashcards and writing feedback, right in Chrome's side panel. Free tools run on your device where Chrome supports it.</p>
  </div>
  <div style="display:flex;gap:20px;align-items:flex-start;height:560px;padding-top:56px">
    <div class="shadow" style="width:300px"><img src="${imgPopup}" style="display:block;width:300px"></div>
    <div class="shadow" style="width:330px;margin-top:40px"><img src="${imgPanelSummary}" style="display:block;width:330px"></div>
  </div></body></html>`);
await wait(200);
await layout.screenshot({ path: path.join(OUT, "promo-marquee-1400x560.png"), scale: "css" });
console.log("wrote promo-marquee-1400x560.png");

copyFileSync(path.join(ROOT, "public/icons/default-128.png"), path.join(OUT, "icon-128.png"));
console.log("wrote icon-128.png");
await ctx.close();
