// Enter Prompt: type a question or essay prompt; the answer streams into the side panel.
import { browser } from "wxt/browser";
import { openSidePanel, postJob } from "@/lib/jobs";
import { send } from "@/lib/messages";
import { t } from "@/lib/i18n";
import { lockedMessage, promptAction } from "@/lib/tools";
import { byId } from "./dom";
import type { ActiveTab } from "./main";
import { showResult } from "./result-dialog";

function setPromptMode(on: boolean): void {
  byId("promptSection").style.display = on ? "block" : "none";
  byId("buttons").style.display = on ? "none" : "block";
  byId("topButtonsContainer").style.display = on ? "none" : "flex";
  byId("blinkSearchContainer").style.display = on ? "none" : "block";
}

export function initPrompt(getTab: () => ActiveTab | null): void {
  const input = byId<HTMLTextAreaElement>("promptInput");

  byId("enterPromptBtn").addEventListener("click", async () => {
    setPromptMode(true);
    input.focus();
    const tab = getTab();
    if (!tab) return;
    try {
      // Pre-fill with the page selection, if any (activeTab is granted while the popup is open).
      const [res] = await browser.scripting.executeScript({
        target: { tabId: tab.tabId },
        func: () => window.getSelection()?.toString().trim() ?? ""
      });
      if (res?.result && !input.value) input.value = res.result;
    } catch {
      // Restricted page; just leave the box empty.
    }
  });

  byId("cancelPromptBtn").addEventListener("click", () => {
    input.value = "";
    setPromptMode(false);
  });

  byId("generatePromptBtn").addEventListener("click", () => {
    const text = input.value.trim();
    if (!text) {
      showResult(t("promptEmpty"), t("tool_enterPrompt"), { isError: true });
      return;
    }
    const tab = getTab();
    const opening = openSidePanel(tab?.windowId); // keep first: needs the click
    void (async () => {
      await opening;
      const { allowed } = await send({ type: "checkAccess", tool: "Enter Prompt" });
      await postJob(allowed
        ? { kind: "prompt", action: promptAction(text), text }
        : { kind: "locked", action: "Enter Prompt", message: lockedMessage() });
      window.close();
    })();
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      byId("generatePromptBtn").click();
    }
  });
}
