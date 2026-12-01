// The in-popup result overlay, used for Blink answers and short messages.
import { t } from "@/lib/i18n";
import { byId } from "./dom";

let returnFocus: HTMLElement | null = null;

export function showResult(text: string, title = "Mimir", { isError = false } = {}): void {
  const overlay = byId("resultPopup");
  if (overlay.style.display !== "flex") returnFocus = document.activeElement as HTMLElement | null;
  byId("resultPopupText").textContent = text;
  byId("resultTitle").textContent = title;
  byId("resultCopyBtn").style.display = isError || !text.trim() ? "none" : "inline-block";
  overlay.style.display = "flex";
  byId("resultCloseBtn").focus();
}

export function hideResult(): void {
  byId("resultPopup").style.display = "none";
  returnFocus?.focus?.();
}

export function initResultDialog(): void {
  const overlay = byId("resultPopup");
  const copyBtn = byId<HTMLButtonElement>("resultCopyBtn");

  byId("resultCloseBtn").addEventListener("click", (e) => {
    e.preventDefault();
    hideResult();
  });
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) hideResult();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && overlay.style.display === "flex") hideResult();
  });

  copyBtn.addEventListener("click", async (e) => {
    e.preventDefault();
    const text = byId("resultPopupText").textContent ?? "";
    if (!text) return;
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      ok = false;
    }
    const original = copyBtn.textContent;
    copyBtn.textContent = ok ? t("copied") : t("copyFailed");
    copyBtn.style.backgroundColor = ok ? "#4CAF50" : "#f44336";
    setTimeout(() => {
      copyBtn.textContent = original;
      copyBtn.style.backgroundColor = "";
    }, 2000);
  });
}
