// Blink: a quick one-line answer, shown right in the popup.
import { apiFetch, friendlyError } from "@/lib/api";
import { API_URL } from "@/lib/config";
import { t } from "@/lib/i18n";
import { send } from "@/lib/messages";
import { byId } from "./dom";
import { showResult } from "./result-dialog";
import { showUpgrade } from "./upgrade";

async function askBlink(): Promise<void> {
  const input = byId<HTMLInputElement>("blinkSearch");
  const spinner = byId("blinkSpinner");
  const container = document.querySelector(".input-container");
  const query = input.value.trim();
  if (!query) {
    showResult(t("blinkEmpty"), t("tool_blink"), { isError: true });
    return;
  }

  const { allowed } = await send({ type: "checkAccess", tool: "Blink" });
  if (!allowed) {
    showUpgrade(t("upgradeLimited", t("tool_blink")));
    return;
  }

  spinner.style.display = "block";
  container?.classList.add("with-spinner");
  try {
    const res = await apiFetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "Blink", text: query, maxWords: 25, concise: true })
    });
    const data = (await res.json().catch(() => ({}))) as { result?: string; error?: string };
    if (res.status === 403) showUpgrade(data.error);
    else if (!res.ok || data.error) showResult(data.error || t("msgRequestFailed", res.status), t("tool_blink"), { isError: true });
    else showResult(data.result || t("noResult"), t("tool_blink"));
  } catch (err) {
    showResult(friendlyError(err), t("tool_blink"), { isError: true });
  } finally {
    spinner.style.display = "none";
    container?.classList.remove("with-spinner");
  }
}

export function initBlink(): void {
  byId("blinkIcon").addEventListener("click", () => void askBlink());
  byId("blinkSearch").addEventListener("keydown", (e) => {
    if (e.key === "Enter") void askBlink();
  });
}
