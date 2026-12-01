// Mimir Editor: get an outline and feedback, write with headings and lists, rewrite
// a selection, vary style, and copy or export. Drafts autosave on this computer.
import { browser } from "wxt/browser";
import { apiFetch, friendlyError } from "@/lib/api";
import { API_URL } from "@/lib/config";
import { AcademicTextHumanizer } from "@/lib/humanizer";
import { localizeDom, t } from "@/lib/i18n";
import { renderMarkdown } from "@/lib/markdown";
import { send } from "@/lib/messages";
import { textStats } from "@/lib/text-stats";
import { logoSrc, watchAppearance } from "@/lib/appearance";
import "@/lib/motion.css";
import { lockedMessage, REWRITE_STYLES, type RewriteStyle } from "@/lib/tools";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Editor markup is missing #${id}`);
  return el as T;
};

const DRAFT_KEY = "editorDraft";
const SAVE_DELAY_MS = 800;

const editor = $("editor");
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function status(text: string, { error = false } = {}): void {
  const el = $("statusMessage");
  el.textContent = text;
  el.classList.toggle("error", error);
}

// ---------------------------------------------------------------- draft + stats

function updateStats(): void {
  const { words, characters, readingMinutes } = textStats(editor.innerText);
  const parts = [t("wordCount", words), t("charCount", characters)];
  if (readingMinutes) parts.push(t("readTime", readingMinutes));
  $("stats").textContent = parts.join(" · ");
}

async function saveDraft(): Promise<void> {
  const html = editor.innerHTML;
  if (editor.innerText.trim()) await browser.storage.local.set({ [DRAFT_KEY]: { html, savedAt: Date.now() } });
  else await browser.storage.local.remove(DRAFT_KEY);
  $("saveState").textContent = t("draftSaved");
}

function contentChanged(): void {
  updateStats();
  $("saveState").textContent = t("draftSaving");
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveDraft(), SAVE_DELAY_MS);
}

/** Puts new content in the editor (undoable where the browser allows) and saves it. */
function setContent(html: string): void {
  editor.focus();
  document.execCommand("selectAll", false);
  // insertHTML keeps the change in the undo history, unlike setting innerHTML.
  if (!document.execCommand("insertHTML", false, html)) editor.innerHTML = html;
  contentChanged();
}

// ---------------------------------------------------------------- Mimir actions

async function generate(prompt: string): Promise<void> {
  const button = $<HTMLButtonElement>("generateBtn");
  const { allowed } = await send({ type: "checkAccess", tool: "Generate Essay" });
  if (!allowed) {
    status(t("editorLimit"), { error: true });
    return;
  }
  $("loadingMessage").hidden = false;
  button.disabled = true;
  status(t("generating"));
  try {
    const res = await apiFetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "Generate Essay", text: prompt })
    });
    const data = (await res.json().catch(() => ({}))) as { result?: string; error?: string };
    if (!res.ok || data.error) throw new Error(data.error || t("msgRequestFailed", res.status));
    setContent(renderMarkdown(data.result ?? "")); // model output is escaped before formatting
    status(t("editorGenerated"));
  } catch (err) {
    status(t("errorPrefix", friendlyError(err)), { error: true });
  } finally {
    $("loadingMessage").hidden = true;
    button.disabled = false;
  }
}

/** The selected text, if the selection is inside the editor. */
function editorSelection(): { text: string; range: Range } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) return null;
  const text = sel.toString().trim();
  return text ? { text, range: range.cloneRange() } : null;
}

async function rewriteSelection(): Promise<void> {
  const picked = editorSelection();
  if (!picked) {
    status(t("rewriteSelectFirst"), { error: true });
    return;
  }
  const style = $<HTMLSelectElement>("rewriteStyle").value as RewriteStyle;
  if (!REWRITE_STYLES.includes(style)) return;
  const { allowed } = await send({ type: "checkAccess", tool: "Rewrite" });
  if (!allowed) {
    status(lockedMessage(), { error: true });
    return;
  }
  const button = $<HTMLButtonElement>("rewriteBtn");
  button.disabled = true;
  status(t("rewriteWorking"));
  try {
    const res = await apiFetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "Rewrite", style, text: picked.text })
    });
    const data = (await res.json().catch(() => ({}))) as { result?: string; error?: string };
    if (!res.ok || !data.result) throw new Error(data.error || t("msgRequestFailed", res.status));
    // Put the selection back where it was, then replace it as one undoable edit.
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(picked.range);
    editor.focus();
    document.execCommand("insertText", false, data.result.trim());
    contentChanged();
    status(t("rewriteDone"));
  } catch (err) {
    status(t("errorPrefix", friendlyError(err)), { error: true });
  } finally {
    button.disabled = false;
  }
}

function humanize(): void {
  const plain = editor.innerText.trim();
  if (!plain) {
    status(t("humanizeEmpty"), { error: true });
    return;
  }
  status(t("humanizing"));
  const humanizer = new AcademicTextHumanizer({ pPassive: 0.35, pSynonym: 0.4, pTransition: 0.45 });
  const varied = humanizer.humanizeText(plain, { passive: true, synonyms: true });
  setContent(varied.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join(""));
  status(t("humanized"));
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(editor.innerText);
    status(t("copied"));
  } catch {
    status(t("copyFailed"), { error: true });
  }
}

function exportDoc(): void {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Mimir Export</title>
<style>body { font-family: Arial, sans-serif; line-height: 1.5; }</style></head><body>${editor.innerHTML}</body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "application/msword" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "mimir-export.doc";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  status(t("exported"));
}

// ---------------------------------------------------------------- formatting

function exec(command: string, value?: string): void {
  // execCommand is deprecated but remains the only built-in way to format a
  // contenteditable (with undo) without a full editor library.
  editor.focus();
  document.execCommand(command, false, value);
  contentChanged();
}

/** Theme colour, Pro packs, custom colour and animations; follows later changes too. */
function startAppearance(): void {
  watchAppearance(document.documentElement, (a) => {
    $<HTMLImageElement>("brandLogo").src = logoSrc(a);
  });
}

async function loadContent(): Promise<void> {
  const { promptEditorEditText, [DRAFT_KEY]: draft } = await browser.storage.local.get(["promptEditorEditText", DRAFT_KEY]);
  if (typeof promptEditorEditText === "string" && promptEditorEditText) {
    // Sent from the side panel ("Open in editor"): it replaces the draft.
    editor.innerHTML = renderMarkdown(promptEditorEditText);
    await browser.storage.local.remove("promptEditorEditText");
    await saveDraft();
  } else if (draft && typeof (draft as { html?: unknown }).html === "string") {
    // Our own saved HTML (from this editor); restored as-is.
    editor.innerHTML = (draft as { html: string }).html;
    $("saveState").textContent = t("draftRestored");
  }
  updateStats();
}

function init(): void {
  localizeDom();
  document.execCommand("defaultParagraphSeparator", false, "p");
  startAppearance();
  void loadContent();

  editor.addEventListener("input", contentChanged);
  $("generateBtn").addEventListener("click", () => {
    const prompt = $<HTMLTextAreaElement>("promptInput").value.trim();
    if (prompt) void generate(prompt);
    else status(t("promptEmpty"), { error: true });
  });
  $("rewriteBtn").addEventListener("click", () => void rewriteSelection());
  $("humanizeBtn").addEventListener("click", humanize);
  $("copyBtn").addEventListener("click", () => void copy());
  $("downloadBtn").addEventListener("click", exportDoc);

  // Keep the selection when clicking toolbar buttons.
  $("toolbar").addEventListener("mousedown", (e) => {
    if ((e.target as HTMLElement).closest("button")) e.preventDefault();
  });
  $("undoBtn").addEventListener("click", () => exec("undo"));
  $("redoBtn").addEventListener("click", () => exec("redo"));
  $("boldBtn").addEventListener("click", () => exec("bold"));
  $("italicBtn").addEventListener("click", () => exec("italic"));
  $("underlineBtn").addEventListener("click", () => exec("underline"));
  $("bulletBtn").addEventListener("click", () => exec("insertUnorderedList"));
  $("numberBtn").addEventListener("click", () => exec("insertOrderedList"));
  $("alignLeftBtn").addEventListener("click", () => exec("justifyLeft"));
  $("alignCenterBtn").addEventListener("click", () => exec("justifyCenter"));
  $("alignRightBtn").addEventListener("click", () => exec("justifyRight"));
  $<HTMLSelectElement>("blockFormat").addEventListener("change", (e) => {
    exec("formatBlock", `<${(e.target as HTMLSelectElement).value}>`);
  });
  $<HTMLSelectElement>("lineSpacing").addEventListener("change", (e) => {
    editor.style.lineHeight = (e.target as HTMLSelectElement).value;
    editor.focus();
  });
}

init();
