// Popup entry: wires the modules together.
import { browser } from "wxt/browser";
import { PRIVACY_URL } from "@/lib/config";
import { localizeDom, t } from "@/lib/i18n";
import { send } from "@/lib/messages";
import { installPaletteShortcut, type PaletteItem } from "@/lib/palette";
import { getTheme, isThemeKey } from "@/lib/theme";
import { POPUP_TOOLS, TOOL_ICONS, TOOL_IDS, toolLabel } from "@/lib/tools";
import { initBlink } from "./blink";
import { byId } from "./dom";
import { initPrompt } from "./prompt";
import { initResultDialog } from "./result-dialog";
import { installTextEffect } from "./text-effect";
import { applyPopupTheme } from "./theme";
import { openEditor, renderTools, runToolInPanel } from "./tools";
import { initUpgrade, showUpgrade } from "./upgrade";

export interface ActiveTab {
  tabId: number;
  windowId: number;
}

// Looked up once on open, so click handlers can open the side panel synchronously.
let activeTab: ActiveTab | null = null;
const getTab = () => activeTab;

function showSettings(on: boolean): void {
  const tools = byId("toolsView");
  const settings = byId("settingsView");
  if (on) {
    tools.classList.remove("active");
    tools.classList.add("slide-in-right");
    settings.classList.add("active", "slide-in-left");
    byId("backToTools").focus();
  } else {
    settings.classList.remove("active");
    settings.classList.add("slide-in-right");
    tools.classList.remove("slide-in-right");
    tools.classList.add("active");
    byId("openSettings").focus();
  }
}

function initSettings(): void {
  byId("openSettings").addEventListener("click", () => showSettings(true));
  byId("backToTools").addEventListener("click", () => showSettings(false));
  (byId("privacyLink") as HTMLAnchorElement).href = PRIVACY_URL;

  const selector = byId<HTMLSelectElement>("themeSelector");
  void getTheme().then((theme) => { selector.value = theme; });
  selector.addEventListener("change", async () => {
    const theme = selector.value;
    if (!isThemeKey(theme)) return;
    await browser.storage.local.set({ theme });
    applyPopupTheme(theme);
    void send({ type: "setIconByTheme", theme });
  });
}

async function openBubble(): Promise<void> {
  if (!activeTab) return;
  try {
    // The bubble's requests go through the background proxy, which adds auth headers.
    await browser.scripting.executeScript({ target: { tabId: activeTab.tabId }, files: ["/bubble.js"] });
    window.close();
  } catch (err) {
    console.error("Bubble mode can't run on this page:", err);
  }
}

function paletteItems(): PaletteItem[] {
  const tools: PaletteItem[] = POPUP_TOOLS.map((tool) => ({
    id: tool.name,
    label: toolLabel(tool.name),
    hint: t("paletteHintSidePanel"),
    icon: TOOL_ICONS[TOOL_IDS[tool.name] ?? ""],
    run: () => runToolInPanel(activeTab, tool.name)
  }));
  return [
    ...tools,
    { id: "blink", label: toolLabel("Blink"), icon: TOOL_ICONS.blink, run: () => byId("blinkSearch").focus() },
    { id: "prompt", label: toolLabel("Enter Prompt"), icon: TOOL_ICONS.enterPrompt, run: () => byId("enterPromptBtn").click() },
    { id: "editor", label: t("editText"), icon: "✏️", run: openEditor },
    { id: "bubble", label: t("bubbleMode"), icon: "🫧", run: () => void openBubble() },
    { id: "settings", label: t("settings"), icon: "⚙️", run: () => showSettings(true) },
    { id: "pro", label: t("goPro"), icon: "⭐", run: () => showUpgrade(t("upgradePitch")) }
  ];
}

async function init(): Promise<void> {
  localizeDom(); // before the text effect splits button labels into spans
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined) activeTab = { tabId: tab.id, windowId: tab.windowId };

  renderTools(getTab);
  initResultDialog();
  initUpgrade();
  initBlink();
  initPrompt(getTab);
  initSettings();
  byId("editTextBtn").addEventListener("click", openEditor);
  byId("bubbleModeBtn").addEventListener("click", () => void openBubble());
  installTextEffect();
  installPaletteShortcut(paletteItems);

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
