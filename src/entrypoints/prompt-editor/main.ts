// Prompt editor: generate a response, edit it with basic formatting, humanize,
// copy or export as a Word-compatible .doc.
import { browser } from "wxt/browser";
import { apiFetch, friendlyError } from "@/lib/api";
import { API_URL } from "@/lib/config";
import { AcademicTextHumanizer } from "@/lib/humanizer";
import { renderMarkdown } from "@/lib/markdown";
import { send } from "@/lib/messages";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Editor markup is missing #${id}`);
  return el as T;
};

const editor = $("editor");
const status = (text: string) => { $("statusMessage").textContent = text; };

async function generate(prompt: string): Promise<void> {
  const loading = $("loadingMessage");
  const { allowed } = await send({ type: "checkAccess", tool: "Generate Essay" });
  if (!allowed) {
    status("You've used today's free prompt. Upgrade to Pro from the Mimir popup for unlimited use.");
    return;
  }
  loading.style.display = "block";
  status("Generating response...");
  try {
    const res = await apiFetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "Generate Essay", text: prompt })
    });
    const data = (await res.json().catch(() => ({}))) as { result?: string; error?: string };
    if (!res.ok || data.error) throw new Error(data.error || `Request failed (${res.status})`);
    // Rendered safely: model output is escaped before formatting.
    editor.innerHTML = renderMarkdown(data.result ?? "");
    status("Response generated successfully");
  } catch (err) {
    const message = friendlyError(err);
    editor.textContent = `Error: ${message}`;
    status(`Error: ${message}`);
  } finally {
    loading.style.display = "none";
  }
}

function humanize(): void {
  const plain = editor.innerText.trim();
  if (!plain) {
    status("No text to humanize. Generate or paste a response first.");
    return;
  }
  const badge = $("humanizeStatus");
  badge.textContent = "Humanizing text...";
  badge.style.display = "block";
  const humanizer = new AcademicTextHumanizer({ pPassive: 0.35, pSynonym: 0.4, pTransition: 0.45 });
  editor.innerText = humanizer.humanizeText(plain, { passive: true, synonyms: true });
  status("Text humanized");
  badge.textContent = "✓ Text rewritten";
  badge.style.color = "#4CAF50";
  setTimeout(() => { badge.style.display = "none"; }, 3000);
}

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(editor.innerText);
    status("Text copied to clipboard!");
  } catch {
    status("Failed to copy text. Please try again or copy manually.");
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
  status("Document exported");
}

function exec(command: string): void {
  // execCommand is deprecated but remains the only built-in way to format a
  // contenteditable without a full editor library.
  document.execCommand(command, false);
  editor.focus();
}

function init(): void {
  void browser.storage.local.get("promptEditorEditText").then(({ promptEditorEditText }) => {
    if (typeof promptEditorEditText === "string" && promptEditorEditText) {
      editor.innerHTML = renderMarkdown(promptEditorEditText);
      void browser.storage.local.remove("promptEditorEditText");
    }
  });

  $("generateBtn").addEventListener("click", () => {
    const prompt = $<HTMLTextAreaElement>("promptInput").value.trim();
    if (prompt) void generate(prompt);
    else status("Please enter a prompt first.");
  });
  $("humanizeBtn").addEventListener("click", humanize);
  $("copyBtn").addEventListener("click", () => void copy());
  $("downloadBtn").addEventListener("click", exportDoc);

  $("boldBtn").addEventListener("click", () => exec("bold"));
  $("italicBtn").addEventListener("click", () => exec("italic"));
  $("underlineBtn").addEventListener("click", () => exec("underline"));
  $("alignLeftBtn").addEventListener("click", () => exec("justifyLeft"));
  $("alignCenterBtn").addEventListener("click", () => exec("justifyCenter"));
  $("alignRightBtn").addEventListener("click", () => exec("justifyRight"));
  $("justifyBtn").addEventListener("click", () => exec("justifyFull"));
  $<HTMLSelectElement>("lineSpacing").addEventListener("change", (e) => {
    editor.style.lineHeight = (e.target as HTMLSelectElement).value;
    editor.focus();
  });
}

init();
