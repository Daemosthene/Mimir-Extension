// The floating "bubble": a small, draggable Mimir toolbox inside the web page.
// Rendered in a Shadow DOM so page CSS can't break it (or be broken by it).
// Requests go through the background proxy, which adds auth headers.
import { browser } from "wxt/browser";
import { API_URL } from "@/lib/config";
import { localizeDom, t } from "@/lib/i18n";
import { renderMarkdown } from "@/lib/markdown";
import { send } from "@/lib/messages";
import { applyPalette } from "@/lib/theme";
import {
  buildRequestBody, gateName, isGated, lockedMessage, promptAction,
  SELECTION_ONLY_TOOLS, TOOL_ICONS, TOOL_IDS, toolLabel
} from "@/lib/tools";

export const BUBBLE_HOST_ID = "mimir-bubble-host";

const BUBBLE_TOOLS = [
  "Summarize", "Explain Like I'm 5", "Translate Text", "Definition", "Turn Professional",
  "Socratic Review", "Daily Brief", "Citation Finder", "Flashcard Generator",
  "Upload Image", "Enter Prompt", "Blink", "AI Detector"
] as const;

const STYLE = `
:host { all: initial; }
* { box-sizing: border-box; }
.card {
  --accent: #5995f6;
  --accent-fill: #3974d3;
  --on-accent: #ffffff;
  width: 312px; max-height: min(520px, calc(100vh - 32px)); display: flex; flex-direction: column;
  background: #1f1f1f; color: #f2f2f2; border: 1px solid #3a3a3a; border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0,0,0,.45); font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  overflow: hidden;
}
.bar { display: flex; align-items: center; gap: 8px; padding: 8px 10px; cursor: grab; user-select: none; border-bottom: 1px solid #333; }
.bar:active { cursor: grabbing; }
.brand { flex: 1; font-weight: 700; color: var(--accent); letter-spacing: .02em; }
button { font: inherit; color: inherit; cursor: pointer; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.icon { background: none; border: 0; width: 28px; height: 28px; border-radius: 6px; font-size: 18px; line-height: 1; color: #bbb; }
.icon:hover { background: #2e2e2e; color: #fff; }
.grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; padding: 10px; }
.tool {
  height: 44px; border-radius: 10px; border: 1px solid #333; background: #262626;
  display: flex; align-items: center; justify-content: center; font-size: 20px;
}
.tool:hover, .tool:focus-visible { background: var(--accent-fill); border-color: var(--accent-fill); }
.tool[aria-busy="true"] { opacity: .5; }
.hint { padding: 0 12px 10px; color: #a3a3a3; font-size: 12px; min-height: 18px; }
form { display: flex; flex-direction: column; gap: 6px; padding: 0 10px 10px; }
textarea, input[type=text] {
  width: 100%; background: #2a2a2a; color: #f2f2f2; border: 1px solid #444; border-radius: 8px;
  padding: 8px; font: inherit; resize: vertical;
}
textarea { min-height: 72px; }
.row { display: flex; gap: 6px; justify-content: flex-end; }
.btn { border: 1px solid #444; background: #2e2e2e; border-radius: 6px; padding: 5px 10px; font-size: 13px; }
.btn.primary { background: var(--accent-fill); border-color: var(--accent-fill); color: var(--on-accent); font-weight: 600; }
.result { border-top: 1px solid #333; display: flex; flex-direction: column; min-height: 0; }
.result-head { display: flex; align-items: center; gap: 6px; padding: 8px 10px 4px; }
.result-head strong { flex: 1; font-size: 13px; }
.body { padding: 4px 12px 12px; overflow-y: auto; word-wrap: break-word; }
.body h2, .body h3, .body h4 { font-size: 14px; margin: 8px 0 4px; }
.body ul, .body ol { margin: 4px 0; padding-left: 20px; }
.body code { background: #2e2e2e; padding: 1px 4px; border-radius: 3px; }
.body.error { color: #ff8a80; }
[hidden] { display: none !important; }
@media (prefers-reduced-motion: no-preference) { .tool { transition: background .15s, border-color .15s; } }
`;

const TEMPLATE = `
<style>${STYLE}</style>
<section class="card" role="dialog" aria-labelledby="mimir-bubble-title">
  <header class="bar">
    <span class="brand" id="mimir-bubble-title">Mimir</span>
    <button class="icon" type="button" data-act="close" data-i18n-aria-label="close" data-i18n-title="close">×</button>
  </header>
  <div class="grid" role="toolbar" data-i18n-aria-label="bubbleTools"></div>
  <div class="hint" data-i18n="bubbleHint"></div>
  <form data-form="prompt" hidden>
    <label hidden for="mimir-bubble-prompt" data-i18n="enterPromptLabel"></label>
    <textarea id="mimir-bubble-prompt" data-i18n-placeholder="enterPromptPlaceholder"></textarea>
    <div class="row">
      <button class="btn" type="button" data-act="cancel" data-i18n="cancel"></button>
      <button class="btn primary" type="submit" data-i18n="generate"></button>
    </div>
  </form>
  <form data-form="blink" hidden>
    <label hidden for="mimir-bubble-blink" data-i18n="blinkLabel"></label>
    <input id="mimir-bubble-blink" type="text" data-i18n-placeholder="blinkPlaceholder">
    <div class="row">
      <button class="btn" type="button" data-act="cancel" data-i18n="cancel"></button>
      <button class="btn primary" type="submit" data-i18n="ask"></button>
    </div>
  </form>
  <div class="result" hidden>
    <div class="result-head">
      <strong data-ref="title"></strong>
      <button class="btn" type="button" data-act="copy" data-i18n="copy" hidden></button>
      <button class="btn primary" type="button" data-act="upgrade" data-i18n="goPro" hidden></button>
      <button class="icon" type="button" data-act="hide-result" data-i18n-aria-label="closeResult" data-i18n-title="closeResult">×</button>
    </div>
    <div class="body" data-ref="body" aria-live="polite"></div>
  </div>
  <input type="file" accept="image/*" data-ref="file" hidden>
</section>`;

type ProxyResult = { success: true; data: unknown } | { success: false; error: string; status: number };

function outputText(data: unknown): string {
  const d = (data ?? {}) as { result?: string; answers?: string | string[]; ocrText?: string; error?: string };
  if (Array.isArray(d.answers)) return d.answers.map((a, i) => `${i + 1}. ${a}`).join("\n");
  return d.result || d.answers || (d.ocrText ? `${t("textFoundInImage")}\n\n${d.ocrText}` : "") || t("noResult");
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

/** Opens the bubble, or closes it if it's already open (the popup button toggles). */
export function mountBubble(): void {
  const existing = document.getElementById(BUBBLE_HOST_ID);
  if (existing) {
    existing.remove();
    return;
  }

  const host = document.createElement("div");
  host.id = BUBBLE_HOST_ID;
  Object.assign(host.style, { position: "fixed", top: "72px", right: "24px", zIndex: "2147483647" });
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = TEMPLATE; // static markup only; dynamic text uses textContent / renderMarkdown
  localizeDom(root);

  const $ = <T extends Element = HTMLElement>(selector: string) => root.querySelector(selector) as T;
  const card = $<HTMLElement>(".card");
  const grid = $<HTMLElement>(".grid");
  const hint = $<HTMLElement>(".hint");
  const result = $<HTMLElement>(".result");
  const resultTitle = $<HTMLElement>('[data-ref="title"]');
  const body = $<HTMLElement>('[data-ref="body"]');
  const copyBtn = $<HTMLButtonElement>('[data-act="copy"]');
  const upgradeBtn = $<HTMLButtonElement>('[data-act="upgrade"]');
  const promptForm = $<HTMLFormElement>('[data-form="prompt"]');
  const blinkForm = $<HTMLFormElement>('[data-form="blink"]');
  const promptInput = $<HTMLTextAreaElement>("textarea");
  const blinkInput = $<HTMLInputElement>('input[type="text"]');
  const fileInput = $<HTMLInputElement>('[data-ref="file"]');
  let lastText = "";
  let busy = false;

  // Remember the page selection: clicking inside the bubble would otherwise lose it.
  const onSelection = () => {
    const sel = document.getSelection();
    const text = sel?.toString().trim() ?? "";
    if (text && !(sel?.anchorNode && host.contains(sel.anchorNode))) lastText = text;
  };
  document.addEventListener("selectionchange", onSelection);
  onSelection();

  const applyTheme = (theme: unknown) => applyPalette(card, theme);
  void browser.storage.local.get("theme").then(({ theme }) => applyTheme(theme));
  const onStorage = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === "local" && changes.theme) applyTheme(changes.theme.newValue);
  };
  browser.storage.onChanged.addListener(onStorage);

  const close = () => {
    document.removeEventListener("selectionchange", onSelection);
    browser.storage.onChanged.removeListener(onStorage);
    host.remove();
  };

  function showResult(title: string, text: string, { error = false, locked = false, done = true } = {}) {
    result.hidden = false;
    resultTitle.textContent = title;
    body.innerHTML = renderMarkdown(text); // escaped: model output never becomes HTML
    body.classList.toggle("error", error);
    copyBtn.hidden = !done || error || locked;
    upgradeBtn.hidden = !locked;
  }

  function showForm(form: HTMLFormElement | null) {
    promptForm.hidden = form !== promptForm;
    blinkForm.hidden = form !== blinkForm;
    hint.hidden = form !== null;
  }

  async function run(action: string, payload: Record<string, unknown>) {
    if (busy) return;
    const label = toolLabel(action);
    if (isGated(action)) {
      const { allowed } = await send({ type: "checkAccess", tool: gateName(action) });
      if (!allowed) return showResult(label, lockedMessage(), { locked: true });
    }
    busy = true;
    grid.querySelectorAll("button").forEach((b) => b.setAttribute("aria-busy", "true"));
    showResult(label, t("working", label), { done: false });
    try {
      const res = (await send({ type: "proxy_api_request", payload: { url: API_URL, body: payload as never } })) as ProxyResult;
      if (res.success) showResult(label, outputText(res.data));
      else if (res.status === 403) showResult(label, res.error || lockedMessage(), { locked: true });
      else showResult(label, res.error, { error: true });
    } catch (err) {
      showResult(label, (err as Error).message, { error: true });
    } finally {
      busy = false;
      grid.querySelectorAll("button").forEach((b) => b.removeAttribute("aria-busy"));
    }
  }

  function runTextTool(action: string) {
    const text = SELECTION_ONLY_TOOLS.has(action) ? lastText : lastText || document.body.innerText.trim();
    if (!text) {
      showResult(toolLabel(action), SELECTION_ONLY_TOOLS.has(action) ? t("msgSelectWord", toolLabel(action)) : t("msgSelectText"));
      return;
    }
    void run(action, buildRequestBody(action, text));
  }

  // Tool grid
  for (const action of BUBBLE_TOOLS) {
    const id = TOOL_IDS[action]!;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tool";
    b.dataset.tool = action;
    b.textContent = TOOL_ICONS[id] ?? "•";
    b.title = toolLabel(action);
    b.setAttribute("aria-label", toolLabel(action));
    b.addEventListener("mouseenter", () => { if (!promptForm.hidden || !blinkForm.hidden) return; hint.textContent = toolLabel(action); });
    b.addEventListener("click", () => {
      if (action === "Enter Prompt") {
        showForm(promptForm);
        if (!promptInput.value) promptInput.value = lastText;
        promptInput.focus();
      } else if (action === "Blink") {
        showForm(blinkForm);
        blinkInput.focus();
      } else if (action === "Upload Image") {
        fileInput.click();
      } else {
        showForm(null);
        runTextTool(action);
      }
    });
    grid.appendChild(b);
  }
  grid.addEventListener("mouseleave", () => { hint.textContent = t("bubbleHint"); });

  // Arrow-key navigation within the tool grid
  grid.addEventListener("keydown", (e) => {
    const buttons = [...grid.querySelectorAll("button")];
    const i = buttons.indexOf(root.activeElement as HTMLButtonElement);
    if (i < 0) return;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 5, ArrowUp: -5 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    buttons[(i + step + buttons.length) % buttons.length]?.focus();
  });

  promptForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = promptInput.value.trim();
    if (!text) return;
    showForm(null);
    void run(promptAction(text), buildRequestBody(promptAction(text), text));
  });
  blinkForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = blinkInput.value.trim();
    if (!text) return;
    void run("Blink", { action: "Blink", text, maxWords: 25, concise: true });
  });
  for (const cancel of root.querySelectorAll('[data-act="cancel"]')) cancel.addEventListener("click", () => showForm(null));

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file || !file.type.startsWith("image/")) return;
    void run("Upload Image", { action: "Upload Image", text: file.name, imageData: await readFile(file) });
  });

  $('[data-act="close"]').addEventListener("click", close);
  $('[data-act="hide-result"]').addEventListener("click", () => { result.hidden = true; });
  upgradeBtn.addEventListener("click", () => void send({ type: "openUpgrade" }));
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(body.innerText);
      copyBtn.textContent = t("copied");
    } catch {
      copyBtn.textContent = t("copyFailed");
    }
    setTimeout(() => { copyBtn.textContent = t("copy"); }, 1500);
  });
  root.addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Escape") close();
  });

  // Drag by the title bar
  const bar = $<HTMLElement>(".bar");
  bar.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const rect = host.getBoundingClientRect();
    const dx = e.clientX - rect.left;
    const dy = e.clientY - rect.top;
    bar.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const x = Math.min(Math.max(0, ev.clientX - dx), window.innerWidth - rect.width);
      const y = Math.min(Math.max(0, ev.clientY - dy), window.innerHeight - 40);
      Object.assign(host.style, { left: `${x}px`, top: `${y}px`, right: "auto" });
    };
    const up = () => {
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", up);
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", up);
  });

  document.documentElement.appendChild(host);
  grid.querySelector("button")?.focus({ preventScroll: true });
}
