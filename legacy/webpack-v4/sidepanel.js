// sidepanel.js — Mimir's native side panel (chrome.sidePanel).
// Jobs arrive from the background through chrome.storage.session ("mimirJob").

const API_URL = `${MIMIR_SERVER_ORIGIN}/api/mimir`;
const IMAGE_URL = `${MIMIR_SERVER_ORIGIN}/api/capture-image`;
const extpay = ExtPay(MIMIR_EXTPAY_ID);

const THEME_COLORS = {
  default: "#4287f5", red: "#A4262C", orange: "#CA5010", darkblue: "#40587C",
  green: "#407855", purple: "#8764B8", teal: "#038387", yellow: "#CEA230",
  white: "#ffffff", black: "#000000"
};

const CHIP_TOOLS = [
  "Summarize", "Explain Like I'm 5", "Definition", "Translate Text",
  "Turn Professional", "Flashcard Generator", "Socratic Review", "Citation Finder"
];
const GATED = new Set([
  "Turn Professional", "Socratic Review", "Daily Brief", "Citation Finder",
  "Flashcard Generator", "Upload Image", "Enter Prompt", "Blink", "AI Detector"
]);

const $ = (id) => document.getElementById(id);
const state = { job: null, action: null, text: "", resultText: "", controller: null, isPro: false };

// ---------- helpers ----------

function buildRequestBody(toolName, text) {
  const base = { action: toolName, text, stream: true };
  switch (toolName) {
    case "Summarize": return { ...base, mode: "concise", includeKeywords: true };
    case "Explain Like I'm 5": return { ...base, simplifyLevel: 5 };
    case "Citation Finder": return { ...base, includeLinks: true, format: "APA" };
    case "Definition": return { ...base, includeExamples: true, simplify: true };
    case "Daily Brief": return { ...base, context: "yesterday", includeTasks: true };
    case "Socratic Review": return { ...base, questionStyle: "dialectic", depth: "high" };
    case "Flashcard Generator": return { ...base, format: "anki", maxCards: 10 };
    case "Turn Professional": return { ...base, tone: "professional", polish: true };
    case "Translate Text": return { ...base, targetLanguage: "en", preserveFormat: true };
    default: return base;
  }
}

// Escape first, then apply a small markdown subset — model output never becomes HTML.
function renderMarkdown(text) {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  return escaped
    .replace(/^### (.+)$/gm, "<h4>$1</h4>")
    .replace(/^## (.+)$/gm, "<h3>$1</h3>")
    .replace(/^# (.+)$/gm, "<h2>$1</h2>")
    .replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/^[-*] (.+)$/gm, "<li>$1</li>")
    .replace(/(?:<li>.*<\/li>\n?)+/g, (m) => `<ul>${m.replace(/\n/g, "")}</ul>`)
    .replace(/^\d+\. (.+)$/gm, "<li>$1</li>")
    .replace(/((?:^|\n)<li>.*<\/li>)+/g, (m) => (m.includes("<ul>") ? m : `<ol>${m.replace(/\n/g, "")}</ol>`))
    .replace(/\n/g, "<br>")
    .replace(/(<\/h[234]>|<\/ul>|<\/ol>)<br>/g, "$1");
}

function show(section) {
  for (const id of ["empty", "workspace", "upload", "locked"]) $(id).hidden = id !== section;
  $("ask-bar").hidden = section !== "workspace";
}

function setResult(text, { streaming = false, error = false } = {}) {
  state.resultText = text;
  const el = $("result");
  el.innerHTML = renderMarkdown(text);
  el.classList.toggle("streaming", streaming);
  el.classList.toggle("error", error);
}

function setBusy(busy) {
  $("stop-btn").hidden = !busy;
  $("copy-btn").hidden = busy || !state.resultText;
  $("retry-btn").hidden = busy || !state.action;
  for (const chip of $("chips").children) chip.disabled = busy;
}

function plansText(plans) {
  return plans.map((p) => {
    const amount = new Intl.NumberFormat(undefined, { style: "currency", currency: p.currency.toUpperCase() })
      .format(p.unitAmountCents / 100);
    if (p.interval === "once") return `${amount} one-time`;
    return `${amount} / ${p.intervalCount > 1 ? `${p.intervalCount} ${p.interval}s` : p.interval}`;
  }).join(" or ");
}

function showLocked(action, message) {
  $("locked-title").textContent = action ? `${action} is a Pro feature` : "Pro feature";
  $("locked-msg").textContent = message || "Upgrade to Pro for unlimited use of every tool.";
  // Keep the user's text and last result reachable.
  $("locked-back").hidden = !(state.job?.kind === "tool" && state.text);
  show("locked");
  extpay.getPlans().then((plans) => {
    if (plans?.length) $("locked-price").textContent = `Mimir Pro: ${plansText(plans)}`;
  }).catch(() => {});
}

// ---------- running tools ----------

async function runTool(action, text) {
  state.controller?.abort();
  state.action = action;
  state.text = text;
  $("result-title").textContent = action;
  for (const chip of $("chips").children) chip.setAttribute("aria-pressed", String(chip.dataset.tool === action));
  show("workspace");
  setResult("", { streaming: true });
  setBusy(true);

  const controller = new AbortController();
  state.controller = controller;

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildRequestBody(action, text)),
      signal: controller.signal
    });

    if (res.status === 403) {
      const data = await res.json().catch(() => ({}));
      showLocked(action, data.error);
      return;
    }

    const type = res.headers.get("content-type") || "";
    if (type.includes("application/json")) {
      // Errors, and tools the server doesn't stream (AI Detector, reminders)
      const data = await res.json();
      if (!res.ok || data.error) setResult(data.error || `Request failed (${res.status})`, { error: true });
      else setResult(data.result || "No result returned.");
      return;
    }
    if (!res.ok || !res.body) {
      setResult(`Request failed (${res.status}). Please try again.`, { error: true });
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let out = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      out += decoder.decode(value, { stream: true });
      setResult(out, { streaming: true });
    }
    setResult(out || "No result returned.");
  } catch (err) {
    if (err.name === "AbortError") {
      setResult(state.resultText + (state.resultText ? "\n\n" : "") + "_Stopped._");
    } else {
      setResult(navigator.onLine ? `Couldn't reach Mimir: ${err.message}` : "You're offline. Check your connection and try again.", { error: true });
    }
  } finally {
    if (state.controller === controller) state.controller = null;
    $("result").classList.remove("streaming");
    setBusy(false);
  }
}

// Re-running from the panel counts against the same free-use limit as the menu.
async function runGated(action, text) {
  if (GATED.has(action) && !state.isPro) {
    const { allowed } = await chrome.runtime.sendMessage({ type: "checkAccess", tool: action });
    if (!allowed) return showLocked(action, "You've used today's free run of this tool. Upgrade to Pro for unlimited use.");
  }
  runTool(action, text);
}

async function uploadImage(file) {
  if (!file || !file.type.startsWith("image/")) return;
  state.action = null;
  $("result-title").textContent = "Upload Image";
  $("chips").replaceChildren();
  $("source").textContent = file.name;
  $("context").hidden = true;
  show("workspace");
  $("ask-bar").hidden = true;
  setResult("Reading your image…", { streaming: true });
  setBusy(true);
  $("retry-btn").hidden = true;

  try {
    const form = new FormData();
    form.append("image", file, file.name);
    const res = await fetch(IMAGE_URL, { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) return showLocked("Upload Image", data.error);
    if (!res.ok) return setResult(data.error || `Request failed (${res.status})`, { error: true });
    const out = Array.isArray(data.answers) ? data.answers.map((a, i) => `${i + 1}. ${a}`).join("\n")
      : data.answers || data.result || (data.ocrText ? `Text found in image:\n\n${data.ocrText}` : "Nothing could be read from this image.");
    setResult(String(out));
  } catch (err) {
    setResult(`Couldn't reach Mimir: ${err.message}`, { error: true });
  } finally {
    $("result").classList.remove("streaming");
    setBusy(false);
    $("retry-btn").hidden = true;
  }
}

// ---------- jobs from the background ----------

function renderSource(source, text) {
  const el = $("source");
  el.replaceChildren();
  if (source?.url) {
    const label = document.createElement("span");
    label.textContent = source.fromSelection ? "Selection from" : "Page:";
    const link = document.createElement("a");
    link.href = source.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = source.title || source.url;
    el.append(label, link);
  }
  $("context").hidden = false;
  $("context").open = false;
  $("context-text").textContent = text.length > 4000 ? text.slice(0, 4000) + "…" : text;
}

function renderChips() {
  const chips = $("chips");
  chips.replaceChildren(...CHIP_TOOLS.map((tool) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.dataset.tool = tool;
    b.textContent = tool;
    if (GATED.has(tool) && !state.isPro) {
      const lock = document.createElement("span");
      lock.className = "lock";
      lock.setAttribute("aria-label", "Pro");
      lock.textContent = "🔒";
      b.append(lock);
    }
    b.addEventListener("click", () => runGated(tool, state.text));
    return b;
  }));
}

function handleJob(job) {
  if (!job || job.id === state.job?.id) return;
  state.job = job;
  switch (job.kind) {
    case "tool":
      renderSource(job.source, job.text);
      renderChips();
      runTool(job.action, job.text); // background already checked the free limit
      break;
    case "upload":
      show("upload");
      break;
    case "locked":
      showLocked(job.action, job.message);
      break;
    case "message":
      $("result-title").textContent = job.action || "Mimir";
      $("source").replaceChildren();
      $("context").hidden = true;
      $("chips").replaceChildren();
      show("workspace");
      $("ask-bar").hidden = true;
      setResult(job.message);
      setBusy(false);
      $("retry-btn").hidden = true;
      break;
  }
}

// ---------- wiring ----------

async function refreshPro() {
  const { isProUser } = await chrome.storage.local.get("isProUser");
  state.isPro = isProUser === true;
  $("pro-badge").hidden = !state.isPro;
  $("upgrade-btn").hidden = state.isPro;
  if (state.job?.kind === "tool") renderChips();
}

async function applyTheme() {
  const { theme } = await chrome.storage.local.get("theme");
  document.documentElement.style.setProperty("--accent", THEME_COLORS[theme] || THEME_COLORS.default);
}

$("upgrade-btn").addEventListener("click", () => extpay.openPaymentPage());
$("locked-upgrade").addEventListener("click", () => extpay.openPaymentPage());
$("locked-login").addEventListener("click", () => extpay.openLoginPage());
$("locked-back").addEventListener("click", () => show("workspace"));
$("stop-btn").addEventListener("click", () => state.controller?.abort());
$("retry-btn").addEventListener("click", () => state.action && runTool(state.action, state.text));
$("copy-btn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(state.resultText);
    $("copy-btn").textContent = "Copied";
  } catch {
    $("copy-btn").textContent = "Copy failed";
  }
  setTimeout(() => { $("copy-btn").textContent = "Copy"; }, 1500);
});

$("ask-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("ask-input").value.trim();
  if (!q) return;
  $("ask-input").value = "";
  runGated("Enter Prompt", `${q}\n\nAnswer using this text as context:\n"""\n${state.text}\n"""`);
});
$("ask-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("ask-form").requestSubmit();
  }
});

const drop = $("drop");
$("file").addEventListener("change", (e) => uploadImage(e.target.files[0]));
drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("file").click(); } });
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  uploadImage(e.dataTransfer.files[0]);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes.mimirJob) handleJob(changes.mimirJob.newValue);
  if (area === "local" && changes.isProUser) refreshPro();
  if (area === "local" && changes.theme) applyTheme();
});

(async () => {
  await Promise.all([applyTheme(), refreshPro()]);
  const { mimirJob } = await chrome.storage.session.get("mimirJob");
  // Only pick up a job that's fresh (the panel was just opened for it).
  if (mimirJob && Date.now() - mimirJob.createdAt < 60_000) handleJob(mimirJob);
})();
