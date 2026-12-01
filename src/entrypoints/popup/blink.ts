// Blink: a quick one-line answer, shown right in the popup. Asked from the
// search palette ("Ask Mimir: …").
import { apiFetch, friendlyError } from "@/lib/api";
import { API_URL } from "@/lib/config";
import { t } from "@/lib/i18n";
import { send } from "@/lib/messages";
import { showResult } from "./result-dialog";
import { showUpgrade } from "./upgrade";

export async function askBlink(rawQuery: string): Promise<void> {
  const query = rawQuery.trim();
  const title = t("tool_blink");
  if (!query) {
    showResult(t("blinkEmpty"), title, { isError: true });
    return;
  }

  const { allowed } = await send({ type: "checkAccess", tool: "Blink" });
  if (!allowed) {
    showUpgrade(t("upgradeLimited", title));
    return;
  }

  showResult(t("loading"), title, { isError: true }); // no Copy button while waiting
  try {
    const res = await apiFetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "Blink", text: query, maxWords: 25, concise: true })
    });
    const data = (await res.json().catch(() => ({}))) as { result?: string; error?: string };
    if (res.status === 403) showUpgrade(data.error);
    else if (!res.ok || data.error) showResult(data.error || t("msgRequestFailed", res.status), title, { isError: true });
    else showResult(data.result || t("noResult"), title);
  } catch (err) {
    showResult(friendlyError(err), title, { isError: true });
  }
}
