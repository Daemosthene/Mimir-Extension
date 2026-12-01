// "Rewrite with Mimir": rewrites the selected text inside an input, textarea or
// contenteditable, in place, so Ctrl+Z undoes it. The functions below are injected
// with scripting.executeScript, so each must be self-contained (no imports).

export interface EditableSelection {
  text: string;
}

/** Injected: the selected text in the focused editable field, or null. */
export function readEditableSelection(): EditableSelection | null {
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|search|email|url|)$/.test(el.type))) {
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    return end > start ? { text: el.value.slice(start, end) } : null;
  }
  const sel = document.getSelection();
  if (el instanceof HTMLElement && el.isContentEditable && sel && !sel.isCollapsed) return { text: sel.toString() };
  return null;
}

/**
 * Injected: replaces `original` with `replacement` if it's still the selection.
 * Uses insertText so the page's undo history (Ctrl+Z) and frameworks see the edit.
 * Returns false when the selection changed while Mimir was working.
 */
export function replaceEditableSelection(original: string, replacement: string): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (el.value.slice(start, end) !== original) return false;
    el.focus();
    if (!document.execCommand("insertText", false, replacement)) {
      el.setRangeText(replacement, start, end, "end");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return true;
  }
  const sel = document.getSelection();
  if (el instanceof HTMLElement && el.isContentEditable && sel && sel.toString().trim() === original.trim()) {
    return document.execCommand("insertText", false, replacement);
  }
  return false;
}

/**
 * Injected: a small status toast in the page (Shadow DOM, so page CSS can't touch it).
 * With `copyText`, shows a Copy button (used when the selection moved).
 */
export function showPageToast(message: string, kind: "info" | "success" | "error", copyText: string | null, copyLabel: string, closeLabel: string): void {
  const HOST = "mimir-toast-host";
  document.getElementById(HOST)?.remove();
  const host = document.createElement("div");
  host.id = HOST;
  host.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147483647;";
  const root = host.attachShadow({ mode: "open" });
  const box = document.createElement("div");
  box.setAttribute("role", kind === "error" ? "alert" : "status");
  const border = kind === "error" ? "#ff8a80" : kind === "success" ? "#7fd18b" : "#5995f6";
  box.style.cssText = `display:flex;gap:10px;align-items:center;max-width:360px;padding:10px 12px;background:#1f1f1f;color:#f2f2f2;border:1px solid #3a3a3a;border-left:4px solid ${border};border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.4);font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;`;
  const text = document.createElement("span");
  text.style.flex = "1";
  text.textContent = message;
  box.appendChild(text);
  const button = (label: string, onClick: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText = "font:inherit;font-size:13px;cursor:pointer;background:#2e2e2e;color:#f2f2f2;border:1px solid #555;border-radius:6px;padding:3px 8px;";
    b.addEventListener("click", onClick);
    box.appendChild(b);
    return b;
  };
  if (copyText) {
    const copy = button(copyLabel, () => {
      void navigator.clipboard.writeText(copyText).then(() => { copy.textContent = "✓"; });
    });
  }
  button(closeLabel, () => host.remove());
  root.appendChild(box);
  document.documentElement.appendChild(host);
  if (kind !== "error" && !copyText) setTimeout(() => host.remove(), kind === "info" ? 15_000 : 4_000);
}
