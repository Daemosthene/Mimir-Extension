// Popup entry: wires the modules together.
import { browser } from "wxt/browser";
import { createDetachedBubble } from "@/bubble/bubble";
import { send } from "@/lib/messages";
import { getTheme, isThemeKey } from "@/lib/theme";
import { initBlink } from "./blink";
import { byId } from "./dom";
import { initPrompt } from "./prompt";
import { initResultDialog } from "./result-dialog";
import { installTextEffect } from "./text-effect";
import { applyPopupTheme } from "./theme";
import { openEditor, renderTools } from "./tools";
import { initUpgrade } from "./upgrade";

export interface ActiveTab {
  tabId: number;
  windowId: number;
}

// Looked up once on open, so click handlers can open the side panel synchronously.
let activeTab: ActiveTab | null = null;
const getTab = () => activeTab;

function initSettings(): void {
  const tools = byId("toolsView");
  const settings = byId("settingsView");
  byId("openSettings").addEventListener("click", () => {
    tools.classList.remove("active");
    tools.classList.add("slide-in-right");
    settings.classList.add("active", "slide-in-left");
  });
  byId("backToTools").addEventListener("click", () => {
    settings.classList.remove("active");
    settings.classList.add("slide-in-right");
    tools.classList.remove("slide-in-right");
    tools.classList.add("active");
  });

  const selector = byId<HTMLSelectElement>("themeSelector");
  void getTheme().then((theme) => { selector.value = theme; });
  selector.addEventListener("change", async () => {
    const theme = selector.value;
    if (!isThemeKey(theme)) return;
    await browser.storage.local.set({ theme });
    applyPopupTheme(theme);
    void send({ type: "themeChanged", theme });
    void send({ type: "setIconByTheme", theme });
  });
}

function initTopButtons(): void {
  byId("editTextBtn").addEventListener("click", openEditor);
  byId("bubbleModeBtn").addEventListener("click", async () => {
    if (!activeTab) return;
    try {
      // The bubble's requests go through the background proxy, which adds auth headers.
      await browser.scripting.executeScript({ target: { tabId: activeTab.tabId }, func: createDetachedBubble });
      window.close();
    } catch (err) {
      console.error("Bubble mode can't run on this page:", err);
    }
  });
}

async function init(): Promise<void> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined) activeTab = { tabId: tab.id, windowId: tab.windowId };

  renderTools(getTab);
  initResultDialog();
  initUpgrade();
  initBlink();
  initPrompt(getTab);
  initSettings();
  initTopButtons();
  installTextEffect();

  applyPopupTheme(await getTheme());
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.theme) applyPopupTheme(changes.theme.newValue);
  });

  // Refresh Pro status each time the popup opens (the background does the work).
  void send({ type: "verifyPro" }).then(({ pro }) => {
    if (pro) byId("mimir-upgrade-modal").hidden = true;
  }).catch(() => {});
}

void init();
