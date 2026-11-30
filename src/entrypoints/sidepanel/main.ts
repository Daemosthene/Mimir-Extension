// Mimir's side panel. Jobs arrive from the background (context menu, shortcuts,
// popup) through chrome.storage.session.
import ExtPay from "extpay";
import { browser } from "wxt/browser";
import { apiFetch, friendlyError } from "@/lib/api";
import { API_URL, EXTPAY_ID, IMAGE_URL, PRIVACY_URL } from "@/lib/config";
import { JOB_FRESH_MS, JOB_KEY, type Job, type PageSource } from "@/lib/jobs";
import { localizeDom, t } from "@/lib/i18n";
import { renderMarkdown } from "@/lib/markdown";
import { send } from "@/lib/messages";
import { installPaletteShortcut, openPalette, type PaletteItem } from "@/lib/palette";
import { formatPlans } from "@/lib/plans";
import { applyPalette } from "@/lib/theme";
import { buildRequestBody, CHIP_TOOLS, isGated, lockedMessage, POPUP_TOOLS, TOOL_ICONS, TOOL_IDS, toolLabel } from "@/lib/tools";

const extpay = ExtPay(EXTPAY_ID);

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Side panel markup is missing #${id}`);
  return el as T;
};

type Section = "empty" | "workspace" | "upload" | "locked";

const state: {
  job: Job | null;
  action: string | null;
  text: string;
  resultText: string;
  controller: AbortController | null;
  isPro: boolean;
  showChips: boolean;
} = { job: null, action: null, text: "", resultText: "", controller: null, isPro: false, showChips: false };

// ---------------------------------------------------------------- rendering

function show(section: Section): void {
  for (const id of ["empty", "workspace", "upload", "locked"] as const) $(id).hidden = id !== section;
  $("ask-bar").hidden = section !== "workspace" || !state.showChips;
}

function setResult(text: string, { streaming = false, error = false } = {}): void {
  state.resultText = text;
  const el = $("result");
  el.innerHTML = renderMarkdown(text);
  el.classList.toggle("streaming", streaming);
  el.classList.toggle("error", error);
}

function setBusy(busy: boolean, { canRetry = true } = {}): void {
  $("stop-btn").hidden = !busy;
  $("copy-btn").hidden = busy || !state.resultText;
  $("editor-btn").hidden = busy || !state.resultText;
  $("retry-btn").hidden = busy || !canRetry || !state.action;
  for (const chip of $("chips").querySelectorAll("button")) chip.disabled = busy;
}

function renderSource(source: PageSource | null, text: string): void {
  const el = $("source");
  el.replaceChildren();
  if (source?.url) {
    const label = document.createElement("span");
    label.textContent = source.fromSelection ? t("selectionFrom") : t("pageLabel");
    const link = document.createElement("a");
    link.href = source.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = source.title || source.url;
    el.append(label, link);
  }
  $("context").hidden = false;
  ($("context") as HTMLDetailsElement).open = false;
  $("context-text").textContent = text.length > 4000 ? `${text.slice(0, 4000)}…` : text;
}

function renderChips(): void {
  const chips = $("chips");
  if (!state.showChips) {
    chips.replaceChildren();
    return;
  }
  chips.replaceChildren(...CHIP_TOOLS.map((tool) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.dataset.tool = tool;
    b.textContent = toolLabel(tool);
    b.setAttribute("aria-pressed", String(tool === state.action));
    if (isGated(tool) && !state.isPro) {
      const lock = document.createElement("span");
      lock.className = "lock";
      lock.setAttribute("aria-label", t("proOnly"));
      lock.textContent = "🔒";
      b.append(lock);
    }
    b.addEventListener("click", () => void runGated(tool, state.text));
    return b;
  }));
}

function showLocked(action: string | null, message?: string): void {
  $("locked-title").textContent = action ? t("lockedTitleTool", toolLabel(action)) : t("lockedTitle");
  $("locked-msg").textContent = message || t("upgradePitch");
  $("locked-back").hidden = !(state.showChips && state.text);
  show("locked");
  extpay.getPlans()
    .then((plans) => {
      if (plans.length) $("locked-price").textContent = t("proPrice", formatPlans(plans));
    })
    .catch(() => {});
}

// ------------------------------------------------------------ running tools

async function runTool(action: string, text: string): Promise<void> {
  state.controller?.abort();
  state.action = action;
  state.text = text;
  $("result-title").textContent = toolLabel(action);
  renderChips();
  show("workspace");
  setResult("", { streaming: true });
  setBusy(true);

  const controller = new AbortController();
  state.controller = controller;

  try {
    const res = await apiFetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildRequestBody(action, text, { stream: true })),
      signal: controller.signal
    });

    if (res.status === 403) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      showLocked(action, data.error);
      return;
    }

    if ((res.headers.get("content-type") ?? "").includes("application/json")) {
      // Errors, and tools the server doesn't stream (AI Detector, reminders)
      const data = (await res.json()) as { result?: string; error?: string };
      if (!res.ok || data.error) setResult(data.error || t("msgRequestFailed", res.status), { error: true });
      else setResult(data.result || t("noResult"));
      return;
    }
    if (!res.ok || !res.body) {
      setResult(t("msgRequestFailed", res.status), { error: true });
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
    setResult(out || t("noResult"));
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      setResult(`${state.resultText}${state.resultText ? "\n\n" : ""}_${t("stopped")}_`);
    } else {
      setResult(friendlyError(err), { error: true });
    }
  } finally {
    if (state.controller === controller) state.controller = null;
    $("result").classList.remove("streaming");
    setBusy(false);
  }
}

/** Re-runs from the panel count against the same free-use limit as the menu. */
async function runGated(action: string, text: string): Promise<void> {
  if (isGated(action) && !state.isPro) {
    const { allowed } = await send({ type: "checkAccess", tool: action });
    if (!allowed) return showLocked(action, lockedMessage());
  }
  await runTool(action, text);
}

async function uploadImage(file: File | undefined): Promise<void> {
  if (!file || !file.type.startsWith("image/")) return;
  state.action = null;
  state.showChips = false;
  $("result-title").textContent = toolLabel("Upload Image");
  $("chips").replaceChildren();
  $("source").textContent = file.name;
  $("context").hidden = true;
  show("workspace");
  setResult(t("readingImage"), { streaming: true });
  setBusy(true, { canRetry: false });

  try {
    const form = new FormData();
    form.append("image", file, file.name);
    const res = await apiFetch(IMAGE_URL, { method: "POST", body: form });
    const data = (await res.json().catch(() => ({}))) as { error?: string; answers?: string | string[]; result?: string; ocrText?: string };
    if (res.status === 403) return showLocked("Upload Image", data.error);
    if (!res.ok) return setResult(data.error || t("msgRequestFailed", res.status), { error: true });
    const out = Array.isArray(data.answers)
      ? data.answers.map((a, i) => `${i + 1}. ${a}`).join("\n")
      : data.answers || data.result || (data.ocrText ? `${t("textFoundInImage")}\n\n${data.ocrText}` : t("nothingInImage"));
    setResult(String(out));
  } catch (err) {
    setResult(friendlyError(err), { error: true });
  } finally {
    $("result").classList.remove("streaming");
    setBusy(false, { canRetry: false });
  }
}

// ------------------------------------------------------------------- jobs

function handleJob(job: Job | undefined): void {
  if (!job || job.id === state.job?.id) return;
  state.job = job;
  switch (job.kind) {
    case "tool":
      state.showChips = true;
      renderSource(job.source, job.text);
      void runTool(job.action, job.text); // background already checked the free limit
      break;
    case "prompt":
      state.showChips = false;
      $("source").replaceChildren();
      $("context").hidden = true;
      void runTool(job.action, job.text);
      break;
    case "upload":
      show("upload");
      break;
    case "locked":
      showLocked(job.action, job.message);
      break;
    case "message":
      state.action = null;
      state.showChips = false;
      $("result-title").textContent = job.action ? toolLabel(job.action) : "Mimir";
      $("source").replaceChildren();
      $("context").hidden = true;
      $("chips").replaceChildren();
      show("workspace");
      setResult(job.message);
      setBusy(false, { canRetry: false });
      $("copy-btn").hidden = true;
      $("editor-btn").hidden = true;
      break;
  }
}

// ------------------------------------------------------------------ wiring

async function refreshPro(): Promise<void> {
  const { isProUser } = await browser.storage.local.get("isProUser");
  state.isPro = isProUser === true;
  $("pro-badge").hidden = !state.isPro;
  $("upgrade-btn").hidden = state.isPro;
  if (state.showChips) renderChips();
}

async function applyTheme(): Promise<void> {
  const { theme } = await browser.storage.local.get("theme");
  applyPalette(document.documentElement, theme);
}

function wire(): void {
  ($("privacy-link") as HTMLAnchorElement).href = PRIVACY_URL;
  $("upgrade-btn").addEventListener("click", () => void extpay.openPaymentPage());
  $("locked-upgrade").addEventListener("click", () => void extpay.openPaymentPage());
  $("locked-login").addEventListener("click", () => void extpay.openLoginPage());
  $("locked-back").addEventListener("click", () => show("workspace"));
  $("stop-btn").addEventListener("click", () => state.controller?.abort());
  $("retry-btn").addEventListener("click", () => {
    if (state.action) void runTool(state.action, state.text);
  });
  $("copy-btn").addEventListener("click", async () => {
    const btn = $("copy-btn");
    try {
      await navigator.clipboard.writeText(state.resultText);
      btn.textContent = t("copied");
    } catch {
      btn.textContent = t("copyFailed");
    }
    setTimeout(() => { btn.textContent = t("copy"); }, 1500);
  });
  $("editor-btn").addEventListener("click", async () => {
    await browser.storage.local.set({ promptEditorEditText: state.resultText });
    await browser.tabs.create({ url: browser.runtime.getURL("/prompt-editor.html") });
  });

  const askInput = $<HTMLTextAreaElement>("ask-input");
  $("ask-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = askInput.value.trim();
    if (!q) return;
    askInput.value = "";
    void runGated("Enter Prompt", `${q}\n\nAnswer using this text as context:\n"""\n${state.text}\n"""`);
  });
  askInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      ($("ask-form") as HTMLFormElement).requestSubmit();
    }
  });

  const drop = $("drop");
  const file = $<HTMLInputElement>("file");
  file.addEventListener("change", () => void uploadImage(file.files?.[0]));
  drop.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      file.click();
    }
  });
  drop.addEventListener("dragover", (e) => {
    e.preventDefault();
    drop.classList.add("over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("over");
    void uploadImage(e.dataTransfer?.files[0]);
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes[JOB_KEY]) handleJob(changes[JOB_KEY].newValue as Job | undefined);
    if (area === "local" && changes.isProUser) void refreshPro();
    if (area === "local" && changes.theme) void applyTheme();
  });
}

/** Runs a tool on the current text, or on the active tab when there's none yet. */
async function runFromPalette(action: string): Promise<void> {
  if (state.text && state.showChips) return runGated(action, state.text);
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined) await send({ type: "runTool", tabId: tab.id, action });
}

function paletteItems(): PaletteItem[] {
  const onText = Boolean(state.text && state.showChips);
  const items: PaletteItem[] = POPUP_TOOLS.map((tool) => ({
    id: tool.name,
    label: toolLabel(tool.name),
    hint: onText ? t("paletteHintThisText") : t("paletteHintThisPage"),
    icon: TOOL_ICONS[TOOL_IDS[tool.name] ?? ""],
    run: () => void (tool.name === "Upload Image" ? show("upload") : runFromPalette(tool.name))
  }));
  if (onText) items.push({ id: "ask", label: t("askLabel"), icon: "💬", run: () => $("ask-input").focus() });
  if (state.resultText) {
    items.push({ id: "copy", label: t("copy"), icon: "📋", run: () => $("copy-btn").click() });
    items.push({ id: "editor", label: t("openInEditor"), icon: "✏️", run: () => $("editor-btn").click() });
  }
  if (state.isPro) {
    items.push({ id: "manage", label: t("manageSubscription"), icon: "⭐", run: () => void extpay.openPaymentPage() });
  } else {
    items.push({ id: "pro", label: t("goPro"), icon: "⭐", run: () => void extpay.openPaymentPage() });
    items.push({ id: "login", label: t("alreadyPaid"), icon: "🔑", run: () => void extpay.openLoginPage() });
  }
  return items;
}

async function init(): Promise<void> {
  localizeDom();
  wire();
  installPaletteShortcut(paletteItems);
  const paletteBtn = $("palette-btn");
  const shortcut = /Mac/i.test(navigator.platform) ? "⌘K" : "Ctrl+K";
  $("palette-key").textContent = shortcut; // decorative; the button's name is the hidden label
  paletteBtn.title = `${t("paletteTitle")} (${shortcut})`;
  paletteBtn.addEventListener("click", () => openPalette(paletteItems()));
  await Promise.all([applyTheme(), refreshPro()]);
  const stored = (await browser.storage.session.get(JOB_KEY))[JOB_KEY] as Job | undefined;
  // Only pick up a job that's fresh (the panel was just opened for it).
  if (stored && Date.now() - stored.createdAt < JOB_FRESH_MS) handleJob(stored);
}

void init();
