// The in-popup result overlay, used for Blink answers and short messages.
import { byId } from "./dom";

export function showResult(text: string, title = "Mimir Result", { isError = false } = {}): void {
  byId("resultPopupText").textContent = text;
  const header = document.querySelector(".result-header-title");
  if (header) header.textContent = title;
  byId("resultCopyBtn").style.display = isError || !text.trim() ? "none" : "inline-block";
  const overlay = byId("resultPopup");
  overlay.style.display = "flex";
  overlay.focus();
}

export function hideResult(): void {
  byId("resultPopup").style.display = "none";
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
    copyBtn.textContent = ok ? "Copied!" : "Failed";
    copyBtn.style.backgroundColor = ok ? "#4CAF50" : "#f44336";
    setTimeout(() => {
      copyBtn.textContent = original;
      copyBtn.style.backgroundColor = "";
    }, 2000);
  });
}
