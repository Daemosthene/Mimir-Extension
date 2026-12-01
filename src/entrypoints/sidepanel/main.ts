// Mimir's side panel. Jobs arrive from the background (context menu, shortcuts,
// popup) through chrome.storage.session. Tools run on-device when possible
// (see lib/ai/engine.ts), otherwise on Mimir's server.
import ExtPay from "extpay";
import { browser } from "wxt/browser";
import { runAction, runChat, type RunOutcome } from "@/lib/ai/engine";
import { downloadDeviceModels, getEngineMode, overallDeviceStatus, type DeviceStatus } from "@/lib/ai/ondevice";
import { apiFetch, friendlyError } from "@/lib/api";
import { EXTPAY_ID, IMAGE_URL, PRIVACY_URL } from "@/lib/config";
import { downloadText, parseFlashcards, slugify, toAnkiFile, toMarkdown } from "@/lib/export";
import {
  addHistory, clearHistory, deleteHistory, historyEnabled, HISTORY_KEY, listHistory, searchHistory, updateHistory,
  type ChatMessage, type Engine, type HistoryEntry
} from "@/lib/history";
import { localizeDom, t } from "@/lib/i18n";
import { JOB_FRESH_MS, JOB_KEY, type Job, type JobSkill, type PageSource } from "@/lib/jobs";
import { base64ToBytes, extractPdfText, originPattern, PDF_FETCH_TIMEOUT_MS, pdfFileName } from "@/lib/pdf";
import { listSkills, SKILL_ACTION, SKILLS_KEY, type Skill } from "@/lib/skills";
// pdf.js "legacy" build: the modern one needs very recent Chrome features and hung in Chrome 139.
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { renderMarkdown } from "@/lib/markdown";
import { send } from "@/lib/messages";
import { installPaletteShortcut, openPalette, type PaletteItem } from "@/lib/palette";
import { formatPlans } from "@/lib/plans";
import { icon } from "@/lib/icons";
import { logoSrc, watchAppearance } from "@/lib/appearance";
import "@/lib/motion.css";
import { CHIP_TOOLS, isGated, lockedMessage, POPUP_TOOLS, toolIcon, toolLabel } from "@/lib/tools";
import { takeFreeUse } from "@/lib/usage";
import { entryTitle, renderHistoryList } from "./history-view";
import { renderSkills, wireSkillsView } from "./skills-view";

const extpay = ExtPay(EXTPAY_ID);

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Side panel markup is missing #${id}`);
  return el as T;
};

type Section = "empty" | "workspace" | "upload" | "locked" | "history" | "skills" | "pdf" | "pick" | "notranscript";

const state = {
  job: null as Job | null,
  section: "empty" as Section,
  /** Tool shown in the result card (null for chat-only or messages). */
  action: null as string | null,
  /** The page text / selection everything runs on. */
  text: "",
  source: null as PageSource | null,
  resultText: "",
  engine: null as Engine | null,
  messages: [] as ChatMessage[],
  historyId: null as string | null,
  controller: null as AbortController | null,
  isPro: false,
  showChips: false,
  /** Last section before opening history/skills, to return to. */
  previous: "empty" as Section,
  /** The skill shown in the result card (action "Custom"). */
  skill: null as JobSkill | null,
  skills: [] as Skill[],
  pdfJob: null as Extract<Job, { kind: "pdf" }> | null,
  /** The tool waiting on "no transcript: use the description instead?" */
  noTranscript: null as { action: string; skillId?: string } | null
};

const resultTitle = () => (state.skill ? state.skill.name : state.action ? toolLabel(state.action) : t("chatTitle"));

// ---------------------------------------------------------------- rendering

function show(section: Section): void {
  state.section = section;
  for (const id of ["empty", "workspace", "upload", "locked", "history", "skills", "pdf", "pick", "notranscript"] as const) $(id).hidden = id !== section;
  $("ask-bar").hidden = section !== "workspace" || !state.text;
  $("history-btn").setAttribute("aria-pressed", String(section === "history"));
  $("skills-btn").setAttribute("aria-pressed", String(section === "skills"));
}

function setResult(text: string, { streaming = false, error = false } = {}): void {
  state.resultText = error ? "" : text;
  const el = $("result");
  el.innerHTML = renderMarkdown(text);
  el.classList.toggle("streaming", streaming);
  el.classList.toggle("error", error);
}

function setEngineBadge(engine: Engine | null): void {
  state.engine = engine;
  const badge = $("engine-badge");
  badge.hidden = !engine;
  if (!engine) return;
  badge.textContent = engine === "device" ? t("engineDevice") : t("engineCloud");
  badge.title = engine === "device" ? t("engineDeviceTitle") : t("engineCloudTitle");
  badge.classList.toggle("device", engine === "device");
}

function setBusy(busy: boolean, { canRetry = true } = {}): void {
  document.documentElement.classList.toggle("busy", busy); // drives the Pro "streaming" animations
  const hasResult = !busy && Boolean(state.resultText);
  $("stop-btn").hidden = !busy;
  $("copy-btn").hidden = !hasResult;
  $("editor-btn").hidden = !hasResult;
  $("export").hidden = !hasResult;
  $("export-anki").hidden = !(hasResult && state.action === "Flashcard Generator" && parseFlashcards(state.resultText).length > 0);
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
  $("context").hidden = !text;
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
      lock.setAttribute("role", "img");
      lock.append(icon("lock", 12, 2));
      b.append(lock);
    }
    b.addEventListener("click", () => void runGated(tool, state.text));
    return b;
  }), ...state.skills.map((skill) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip skill";
    b.dataset.skill = skill.id;
    b.append(icon("custom", 12, 2), skill.name);
    b.setAttribute("aria-pressed", String(state.skill?.id === skill.id));
    b.addEventListener("click", () => void runTool(SKILL_ACTION, state.text, skill));
    return b;
  }));
}

function renderThread(streamingText?: string): void {
  const thread = $("thread");
  const nodes = state.messages.map((m) => {
    const div = document.createElement("div");
    div.className = `msg ${m.role}`;
    if (m.role === "user") div.textContent = m.content;
    else div.innerHTML = renderMarkdown(m.content);
    return div;
  });
  if (streamingText !== undefined) {
    const div = document.createElement("div");
    div.className = "msg assistant streaming";
    div.innerHTML = renderMarkdown(streamingText);
    nodes.push(div);
  }
  thread.replaceChildren(...nodes);
  thread.lastElementChild?.scrollIntoView({ block: "nearest" });
}

function showLocked(action: string | null, message?: string): void {
  $("locked-title").textContent = action ? t("lockedTitleTool", toolLabel(action)) : t("lockedTitle");
  $("locked-msg").textContent = message || t("upgradePitch");
  $("locked-back").hidden = !state.text;
  show("locked");
  extpay.getPlans()
    .then((plans) => {
      if (plans.length) $("locked-price").textContent = t("proPrice", formatPlans(plans));
    })
    .catch(() => {});
}

/** Resets the workspace for new text (a tool run or a chat). */
function openWorkspace(text: string, source: PageSource | null, { chips = true, chatOnly = false } = {}): void {
  state.controller?.abort();
  state.text = text;
  state.source = source;
  state.messages = [];
  state.historyId = null;
  state.showChips = chips;
  state.action = null;
  state.skill = null;
  renderSource(source, text);
  renderChips();
  renderThread();
  $("result-card").hidden = chatOnly;
  $("chat-hint").hidden = !chatOnly;
  setResult("");
  setEngineBadge(null);
  $("device-retry").hidden = true;
  show("workspace");
}

// ------------------------------------------------------------ running tools

function deviceMessage(status: DeviceStatus | "error"): string {
  return status === "downloadable" || status === "downloading" ? t("deviceNotDownloaded") : t("deviceUnsupported");
}

async function runTool(action: string, text: string, skill: JobSkill | null = null): Promise<void> {
  state.controller?.abort();
  const controller = new AbortController();
  state.controller = controller;
  state.action = action;
  state.skill = skill ? { id: skill.id, name: skill.name, instructions: skill.instructions } : null;
  state.text = text;
  state.messages = [];
  state.historyId = null;
  renderThread();
  $("result-card").hidden = false;
  $("chat-hint").hidden = true;
  $("device-retry").hidden = true;
  $("result-title").textContent = resultTitle();
  renderChips();
  show("workspace");
  setResult("", { streaming: true });
  setEngineBadge(null);
  setBusy(true);

  let outcome: RunOutcome;
  try {
    outcome = await runAction(action, text, {
      signal: controller.signal,
      instructions: skill?.instructions,
      onChunk: (full) => { if (state.controller === controller) setResult(full, { streaming: true }); },
      // Skills are free on-device; on the cloud they count as Enter Prompt.
      allowCloud: skill ? async () => state.isPro || (await takeFreeUse(SKILL_ACTION)) : undefined
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      if (state.controller === controller) setResult(`${state.resultText}${state.resultText ? "\n\n" : ""}_${t("stopped")}_`);
    } else {
      setResult(friendlyError(err), { error: true });
    }
    finishRun(controller);
    return;
  }
  if (state.controller !== controller) return; // superseded

  switch (outcome.status) {
    case "ok":
      setResult(outcome.text || t("noResult"));
      setEngineBadge(outcome.engine);
      if (outcome.text) {
        const entry = await addHistory({
          action, input: text, result: outcome.text, source: state.source, engine: outcome.engine,
          ...(skill ? { skill: { name: skill.name, instructions: skill.instructions } } : {})
        });
        state.historyId = entry?.id ?? null;
      }
      break;
    case "locked":
      finishRun(controller);
      return showLocked(skill ? "Enter Prompt" : action, outcome.message || lockedMessage());
    case "error":
      setResult(outcome.message, { error: true });
      setEngineBadge(outcome.engine);
      break;
    case "device-required":
      setResult(deviceMessage(outcome.deviceStatus), { error: true });
      $("device-retry").hidden = outcome.deviceStatus !== "downloadable";
      break;
  }
  finishRun(controller);
}

function finishRun(controller: AbortController): void {
  if (state.controller === controller) state.controller = null;
  $("result").classList.remove("streaming");
  setBusy(false);
}

/** Re-runs from the panel count against the same free-use limit as the menu. */
async function runGated(action: string, text: string): Promise<void> {
  if (isGated(action) && !state.isPro) {
    if (!(await takeFreeUse(action))) return showLocked(action, lockedMessage());
  }
  await runTool(action, text);
}

/** A follow-up question about the page (and the result shown, if any). */
async function ask(question: string): Promise<void> {
  state.controller?.abort();
  const controller = new AbortController();
  state.controller = controller;
  const prior = [...state.messages];
  state.messages.push({ role: "user", content: question });
  renderThread("");
  $("stop-btn").hidden = false;

  const context = state.resultText && state.action
    ? `${state.text}\n\n(${resultTitle()} result shown to the user:)\n${state.resultText}`
    : state.text;
  const finish = () => {
    if (state.controller === controller) state.controller = null;
    $("stop-btn").hidden = true;
  };

  let outcome: RunOutcome;
  try {
    outcome = await runChat(context, prior, question, {
      signal: controller.signal,
      onChunk: (full) => { if (state.controller === controller) renderThread(full); },
      allowCloud: async () => state.isPro || (await takeFreeUse("Enter Prompt"))
    });
  } catch (err) {
    const stopped = (err as Error).name === "AbortError";
    state.messages.push({ role: "assistant", content: stopped ? `_${t("stopped")}_` : friendlyError(err) });
    renderThread();
    finish();
    return;
  }

  switch (outcome.status) {
    case "ok":
      state.messages.push({ role: "assistant", content: outcome.text || t("noResult") });
      if (state.historyId) {
        await updateHistory(state.historyId, { messages: state.messages });
      } else {
        const entry = await addHistory({ action: "Chat", input: state.text, result: state.resultText, source: state.source, engine: outcome.engine, messages: state.messages });
        state.historyId = entry?.id ?? null;
      }
      break;
    case "locked":
      state.messages.pop();
      renderThread();
      finish();
      return showLocked("Enter Prompt", outcome.message || lockedMessage());
    case "error":
      state.messages.push({ role: "assistant", content: outcome.message });
      break;
    case "device-required":
      state.messages.push({ role: "assistant", content: deviceMessage(outcome.deviceStatus) });
      break;
  }
  renderThread();
  finish();
}

async function uploadImage(file: File | undefined): Promise<void> {
  if (!file || !file.type.startsWith("image/")) return;
  openWorkspace("", null, { chips: false });
  state.action = "Upload Image";
  $("result-title").textContent = toolLabel("Upload Image");
  $("source").textContent = file.name;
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
    setEngineBadge("cloud");
    await addHistory({ action: "Upload Image", input: file.name, result: String(out), source: null, engine: "cloud" });
  } catch (err) {
    setResult(friendlyError(err), { error: true });
  } finally {
    $("result").classList.remove("streaming");
    setBusy(false, { canRetry: false });
  }
}

// ----------------------------------------------------------------- export

function currentEntry(): Pick<HistoryEntry, "action" | "result" | "source" | "createdAt" | "messages"> {
  return { action: state.action ?? "Chat", result: state.resultText, source: state.source, createdAt: Date.now(), messages: state.messages };
}

const markdownLabels = () => ({ sourceLabel: t("mdSource"), askedLabel: t("mdYou"), answerLabel: "Mimir" });

function exportMarkdown(): void {
  const title = resultTitle();
  const md = toMarkdown(currentEntry(), { title, ...markdownLabels() });
  downloadText(`${slugify(`${title} ${state.source?.title ?? ""}`)}.md`, md);
}

async function copyMarkdown(): Promise<void> {
  const title = resultTitle();
  await navigator.clipboard.writeText(toMarkdown(currentEntry(), { title, ...markdownLabels() })).catch(() => {});
}

function exportAnki(): void {
  const cards = parseFlashcards(state.resultText);
  if (cards.length) downloadText(`${slugify(`flashcards ${state.source?.title ?? ""}`)}.txt`, toAnkiFile(cards), "text/plain;charset=utf-8");
}

async function exportAllHistory(): Promise<void> {
  const entries = await listHistory();
  if (!entries.length) return;
  const md = entries.map((e) => toMarkdown(e, { title: entryTitle(e), ...markdownLabels() }).replace(/^# /, "## ")).join("\n---\n\n");
  downloadText(`mimir-history-${new Date().toISOString().slice(0, 10)}.md`, `# ${t("history")}\n\n${md}`);
}

// ---------------------------------------------------------------- history

async function renderHistory(): Promise<void> {
  const [enabled, entries] = await Promise.all([historyEnabled(), listHistory()]);
  const matches = searchHistory(entries, $<HTMLInputElement>("history-search").value, toolLabel);
  $("history-off").hidden = enabled;
  $("history-empty").hidden = matches.length > 0 || !enabled;
  $("history-clear").hidden = entries.length === 0;
  $("history-export").hidden = entries.length === 0;
  renderHistoryList($("history-list"), matches, {
    onOpen: openHistoryEntry,
    onDelete: async (entry) => {
      await deleteHistory(entry.id);
      if (state.historyId === entry.id) state.historyId = null;
    }
  });
}

function toggleHistory(): void {
  if (state.section === "history") {
    show(state.previous === "history" ? "empty" : state.previous);
    return;
  }
  state.previous = state.section;
  show("history");
  void renderHistory();
  $("history-search").focus();
}

function openHistoryEntry(entry: HistoryEntry): void {
  const isChat = entry.action === "Chat" && !entry.result;
  openWorkspace(entry.input, entry.source, { chips: entry.action !== "Upload Image", chatOnly: isChat });
  state.historyId = entry.id;
  state.messages = [...(entry.messages ?? [])];
  if (!isChat) {
    state.action = entry.action;
    state.skill = entry.skill ? { id: "", ...entry.skill } : null;
    $("result-title").textContent = entryTitle(entry);
    setResult(entry.result);
    setEngineBadge(entry.engine);
    renderChips();
  }
  renderThread();
  setBusy(false, { canRetry: entry.action !== "Upload Image" });
  show("workspace");
}

// ------------------------------------------------------------------- jobs

function handleJob(job: Job | undefined): void {
  if (!job || job.id === state.job?.id) return;
  state.job = job;
  switch (job.kind) {
    case "tool":
      openWorkspace(job.text, job.source);
      void runTool(job.action, job.text, job.skill ?? null); // background already checked the free limit
      break;
    case "pdf":
      void handlePdfJob(job);
      break;
    case "prompt":
      openWorkspace(job.text, null, { chips: false });
      renderSource(null, "");
      void runTool(job.action, job.text);
      break;
    case "chat":
      openWorkspace(job.text, job.source, { chatOnly: true });
      $("ask-input").focus();
      break;
    case "history":
      state.previous = state.section === "history" ? "empty" : state.section;
      show("history");
      void renderHistory();
      break;
    case "skills":
      if (state.section !== "skills") toggleSkills();
      break;
    case "noTranscript":
      state.noTranscript = { action: job.action, skillId: job.skillId };
      $("notranscript-msg").textContent = t("noTranscriptBody", job.title);
      show("notranscript");
      break;
    case "pick":
      $("pick-msg").textContent = t(job.reason === "transcript" ? "pickTranscriptBody" : "pickBody", job.skillName ?? toolLabel(job.action));
      show("pick");
      break;
    case "upload":
      show("upload");
      break;
    case "locked":
      showLocked(job.action, job.message);
      break;
    case "message":
      openWorkspace("", null, { chips: false });
      $("result-title").textContent = job.action ? toolLabel(job.action) : "Mimir";
      setResult(job.message);
      setBusy(false, { canRetry: false });
      $("copy-btn").hidden = true;
      $("editor-btn").hidden = true;
      $("export").hidden = true;
      break;
  }
}

// ----------------------------------------------------------------- skills

const skillsOptions = {
  canRun: () => Boolean(state.text && state.showChips),
  run: (skill: Skill) => void runSkill(skill)
};

async function refreshSkills(): Promise<void> {
  state.skills = await listSkills();
  if (state.showChips) renderChips();
  if (state.section === "skills") await renderSkills(skillsOptions);
}

/** Runs a skill on the current text, or on the active tab when there's none. */
async function runSkill(skill: Skill): Promise<void> {
  if (state.text && state.showChips) {
    show("workspace");
    return runTool(SKILL_ACTION, state.text, skill);
  }
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined) await send({ type: "runTool", tabId: tab.id, action: SKILL_ACTION, skillId: skill.id });
}

function toggleSkills(): void {
  if (state.section === "skills") {
    show(state.previous === "skills" || state.previous === "history" ? "empty" : state.previous);
    return;
  }
  if (state.section !== "history") state.previous = state.section;
  show("skills");
  void renderSkills(skillsOptions);
  $("skill-new").focus();
}

// ------------------------------------------------------------------- PDFs

async function handlePdfJob(job: Extract<Job, { kind: "pdf" }>): Promise<void> {
  state.pdfJob = job;
  const host = new URL(job.url).host;
  $("pdf-title").textContent = job.skill?.name ?? (job.action === "Chat" ? t("menuChat") : toolLabel(job.action));
  $("pdf-msg").textContent = t("pdfPermission", host);
  $("pdf-status").textContent = "";
  $("pdf-allow").hidden = true;
  show("pdf");
  const granted = await browser.permissions.contains({ origins: [originPattern(job.url)] }).catch(() => false);
  if (granted) return readPdf(job);
  $("pdf-allow").hidden = false;
  $("pdf-allow").focus();
}

/** A damaged or unusual PDF shouldn't leave "Reading…" on screen forever. */
function withPdfTimeout<T>(work: Promise<T>, ms = 60_000): Promise<T> {
  return Promise.race([work, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(t("pdfTimeout"))), ms))]);
}

async function readPdf(job: Extract<Job, { kind: "pdf" }>): Promise<void> {
  $("pdf-allow").hidden = true;
  $("pdf-status").textContent = t("pdfReading");
  try {
    // Downloaded by the background service worker (see fetchPdf there), then read here.
    // The background gives up after PDF_FETCH_TIMEOUT_MS; this covers a reply that never comes.
    const download = await withPdfTimeout(send({ type: "fetchPdf", url: job.url }), PDF_FETCH_TIMEOUT_MS + 5_000);
    if (!download.ok) {
      if (download.error === "permission") {
        // Permission was removed meanwhile: ask again.
        $("pdf-status").textContent = "";
        $("pdf-allow").hidden = false;
        return;
      }
      throw new Error(
        download.error === "tooLarge" ? t("pdfTooLarge")
          : download.error === "notPdf" ? t("pdfNotPdf")
            : download.error === "timeout" ? t("pdfTimeout")
              : t("msgRequestFailed", download.status ?? 0)
      );
    }
    const bytes = base64ToBytes(download.base64);
    const { text, truncated } = await withPdfTimeout(extractPdfText(bytes, {
      load: () => import("pdfjs-dist/legacy/build/pdf.mjs") as never, // lazy: only loads when a PDF is opened
      workerSrc: pdfWorkerUrl
    }));
    if (!text.trim()) {
      $("pdf-status").textContent = t("pdfNoText");
      return;
    }
    $("pdf-status").textContent = "";
    const source: PageSource = { title: job.title || pdfFileName(job.url), url: job.url, fromSelection: false };
    const body = truncated ? `${text}\n\n[${t("pdfTruncated")}]` : text;
    if (job.action === "Chat") {
      openWorkspace(body, source, { chatOnly: true });
      $("ask-input").focus();
      return;
    }
    if (!job.skill && isGated(job.action) && !state.isPro && !(await takeFreeUse(job.action))) {
      return showLocked(job.action, lockedMessage());
    }
    openWorkspace(body, source);
    await runTool(job.action, body, job.skill ?? null);
  } catch (err) {
    $("pdf-status").textContent = t("pdfFailed", friendlyError(err));
  }
}

// ------------------------------------------------------------ on-device AI

async function refreshDeviceStatus(): Promise<void> {
  const box = $("device-status");
  const mode = await getEngineMode();
  const status = mode === "cloud" ? "unavailable" : await overallDeviceStatus();
  box.hidden = mode === "cloud" || (status === "unavailable" && mode !== "device");
  $("device-status-text").textContent = {
    available: t("deviceReady"),
    downloadable: t("deviceDownloadable"),
    downloading: t("deviceDownloading"),
    unavailable: t("deviceUnsupported")
  }[status];
  $("device-download").hidden = status !== "downloadable";
}

/** Must run in a click handler: model downloads need user activation. */
function startDeviceDownload(after?: () => void): void {
  const bar = $<HTMLProgressElement>("device-progress");
  bar.hidden = false;
  $("device-download").hidden = true;
  $("device-retry").hidden = true;
  $("device-status-text").textContent = t("deviceDownloading");
  void downloadDeviceModels((fraction) => { bar.value = fraction; })
    .then(() => refreshDeviceStatus())
    .catch(() => {})
    .finally(() => {
      bar.hidden = true;
      after?.();
    });
}

// ------------------------------------------------------------------ wiring

async function refreshPro(): Promise<void> {
  const { isProUser } = await browser.storage.local.get("isProUser");
  state.isPro = isProUser === true;
  $("pro-badge").hidden = !state.isPro;
  $("upgrade-btn").hidden = state.isPro;
  if (state.showChips) renderChips();
}

/** Theme colour, Pro packs, custom colour and animations; follows later changes too. */
function startAppearance(): void {
  watchAppearance(document.documentElement, (a) => {
    ($("brand-logo") as HTMLImageElement).src = logoSrc(a);
  });
}

function wire(): void {
  ($("privacy-link") as HTMLAnchorElement).href = PRIVACY_URL;
  $("upgrade-btn").addEventListener("click", () => void extpay.openPaymentPage());
  $("locked-upgrade").addEventListener("click", () => void extpay.openPaymentPage());
  $("locked-login").addEventListener("click", () => void extpay.openLoginPage());
  $("locked-back").addEventListener("click", () => show("workspace"));
  $("stop-btn").addEventListener("click", () => state.controller?.abort());
  $("retry-btn").addEventListener("click", () => {
    if (state.skill) void runTool(SKILL_ACTION, state.text, state.skill);
    else if (state.action) void runGated(state.action, state.text);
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

  const closeExport = () => { ($("export") as HTMLDetailsElement).open = false; };
  $("export-md").addEventListener("click", () => { exportMarkdown(); closeExport(); });
  $("export-copy-md").addEventListener("click", () => { void copyMarkdown(); closeExport(); });
  $("export-anki").addEventListener("click", () => { exportAnki(); closeExport(); });
  $("export").addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeExport(); ($("export").querySelector("summary") as HTMLElement).focus(); }
  });

  $("device-download").addEventListener("click", () => startDeviceDownload());
  $("device-retry").addEventListener("click", () => startDeviceDownload(() => {
    if (state.action) void runTool(state.action, state.text);
  }));

  $("history-btn").addEventListener("click", toggleHistory);
  $("skills-btn").addEventListener("click", toggleSkills);
  $("notranscript-use").addEventListener("click", async () => {
    const pending = state.noTranscript;
    state.noTranscript = null;
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!pending || tab?.id === undefined) return show("empty");
    await send({ type: "runTool", tabId: tab.id, action: pending.action, skillId: pending.skillId, youtubeDescription: true });
  });
  $("notranscript-pick").addEventListener("click", async () => {
    const pending = state.noTranscript;
    state.noTranscript = null;
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!pending || tab?.id === undefined) return show("empty");
    await send({ type: "pickHere", tabId: tab.id, action: pending.action, skillId: pending.skillId });
  });
  $("notranscript-cancel").addEventListener("click", () => {
    state.noTranscript = null;
    show("empty");
  });
  $("pick-whole").addEventListener("click", () => void send({ type: "pickWholePage" }));
  $("pick-cancel").addEventListener("click", () => {
    void send({ type: "cancelPick", from: "panel" });
    show("empty");
  });
  wireSkillsView(skillsOptions);
  // Must call permissions.request() straight from the click (it needs the gesture).
  $("pdf-allow").addEventListener("click", () => {
    const job = state.pdfJob;
    if (!job) return;
    void browser.permissions.request({ origins: [originPattern(job.url)] }).then((granted) => {
      if (granted) void readPdf(job);
      else $("pdf-status").textContent = t("pdfDenied");
    });
  });
  $("history-search").addEventListener("input", () => void renderHistory());
  $("history-export").addEventListener("click", () => void exportAllHistory());
  $("history-clear").addEventListener("click", async () => {
    if (!confirm(t("historyClearConfirm"))) return;
    await clearHistory();
    state.historyId = null;
  });

  const askInput = $<HTMLTextAreaElement>("ask-input");
  $("ask-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = askInput.value.trim();
    if (!q || !state.text) return;
    askInput.value = "";
    void ask(q);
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
    if (area === "local" && changes.engine) void refreshDeviceStatus();
    if (area === "local" && (changes[HISTORY_KEY] || changes.historyEnabled) && state.section === "history") void renderHistory();
    if (area === "local" && changes[SKILLS_KEY]) void refreshSkills();
  });
}

/** Runs a tool on the current text, or on the active tab when there's none yet. */
async function runFromPalette(action: string): Promise<void> {
  if (state.text && state.showChips && action !== "Chat") return runGated(action, state.text);
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined) await send({ type: "runTool", tabId: tab.id, action });
}

function paletteItems(): PaletteItem[] {
  const onText = Boolean(state.text && state.showChips);
  const items: PaletteItem[] = POPUP_TOOLS.map((tool) => ({
    id: tool.name,
    label: toolLabel(tool.name),
    hint: onText ? t("paletteHintThisText") : t("paletteHintThisPage"),
    icon: toolIcon(tool.name),
    run: () => void (tool.name === "Upload Image" ? show("upload") : runFromPalette(tool.name))
  }));
  items.push({ id: "chat", label: t("menuChat"), icon: "chat", hint: t("paletteHintThisPage"), run: () => void runFromPalette("Chat") });
  if (state.text) items.push({ id: "ask", label: t("askLabel"), icon: "chat", run: () => $("ask-input").focus() });
  items.push({ id: "history", label: t("history"), icon: "history", run: toggleHistory });
  for (const skill of state.skills) {
    items.push({ id: `skill:${skill.id}`, label: skill.name, icon: "custom", hint: onText ? t("paletteHintThisText") : t("paletteHintThisPage"), run: () => void runSkill(skill) });
  }
  items.push({ id: "skills", label: t("skillsManage"), icon: "skills", run: toggleSkills });
  if (state.resultText) {
    items.push({ id: "copy", label: t("copy"), icon: "copy", run: () => $("copy-btn").click() });
    items.push({ id: "export-md", label: t("exportMarkdown"), icon: "download", run: exportMarkdown });
    items.push({ id: "editor", label: t("openInEditor"), icon: "editor", run: () => $("editor-btn").click() });
  }
  if (state.isPro) {
    items.push({ id: "manage", label: t("manageSubscription"), icon: "pro", run: () => void extpay.openPaymentPage() });
  } else {
    items.push({ id: "pro", label: t("goPro"), icon: "pro", run: () => void extpay.openPaymentPage() });
    items.push({ id: "login", label: t("alreadyPaid"), icon: "key", run: () => void extpay.openLoginPage() });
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
  paletteBtn.setAttribute("aria-keyshortcuts", /Mac/i.test(navigator.platform) ? "Meta+K" : "Control+K");
  $("close-btn").addEventListener("click", () => window.close());
  paletteBtn.addEventListener("click", () => openPalette(paletteItems()));
  startAppearance();
  await Promise.all([refreshPro(), refreshDeviceStatus(), refreshSkills()]);
  const stored = (await browser.storage.session.get(JOB_KEY))[JOB_KEY] as Job | undefined;
  // Only pick up a job that's fresh (the panel was just opened for it).
  if (stored && Date.now() - stored.createdAt < JOB_FRESH_MS) handleJob(stored);
}

void init();
