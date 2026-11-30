// Popup entry: wires the modules together.
import { browser } from "wxt/browser";
import { PRIVACY_URL } from "@/lib/config";
import { localizeDom, t } from "@/lib/i18n";
import { send } from "@/lib/messages";
import { installPaletteShortcut, type PaletteItem } from "@/lib/palette";
import { downloadDeviceModels, ENGINE_KEY, getEngineMode, overallDeviceStatus } from "@/lib/ai/ondevice";
import { clearHistory, historyEnabled, HISTORY_ENABLED_KEY } from "@/lib/history";
import { openSidePanel, postJob } from "@/lib/jobs";
import { listSkills, SKILL_ACTION, type Skill } from "@/lib/skills";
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
let skills: Skill[] = [];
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

async function refreshDeviceStatus(): Promise<void> {
  const status = await overallDeviceStatus();
  byId("deviceStatusText").textContent = {
    available: t("deviceReady"),
    downloadable: t("deviceDownloadable"),
    downloading: t("deviceDownloading"),
    unavailable: t("deviceUnsupported")
  }[status];
  byId("deviceDownloadBtn").hidden = status !== "downloadable";
}

function initAiSettings(): void {
  const engine = byId<HTMLSelectElement>("engineSelector");
  void getEngineMode().then((mode) => { engine.value = mode; });
  engine.addEventListener("change", () => void browser.storage.local.set({ [ENGINE_KEY]: engine.value }));
  void refreshDeviceStatus();

  // Model downloads need a click (user activation), so this starts from the button.
  byId("deviceDownloadBtn").addEventListener("click", () => {
    const bar = byId<HTMLProgressElement>("deviceProgress");
    bar.hidden = false;
    byId("deviceDownloadBtn").hidden = true;
    byId("deviceStatusText").textContent = t("deviceDownloading");
    void downloadDeviceModels((f) => { bar.value = f; }).finally(() => {
      bar.hidden = true;
      void refreshDeviceStatus();
    });
  });

  const history = byId<HTMLInputElement>("historyToggle");
  void historyEnabled().then((on) => { history.checked = on; });
  history.addEventListener("change", () => void browser.storage.local.set({ [HISTORY_ENABLED_KEY]: history.checked }));
  byId("historyClearBtn").addEventListener("click", async () => {
    if (!confirm(t("historyClearConfirm"))) return;
    await clearHistory();
    byId("historyClearBtn").textContent = t("historyCleared");
  });
}

function openHistoryPanel(): void {
  const opening = openSidePanel(activeTab?.windowId); // keep first: needs the gesture
  void opening.then(() => postJob({ kind: "history" })).finally(() => window.close());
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
    { id: "chat", label: t("menuChat"), icon: TOOL_ICONS.chat, hint: t("paletteHintSidePanel"), run: () => runToolInPanel(activeTab, "Chat") },
    { id: "history", label: t("history"), icon: "🕘", hint: t("paletteHintSidePanel"), run: openHistoryPanel },
    ...skills.map((skill) => ({
      id: `skill:${skill.id}`, label: skill.name, icon: "✨", hint: t("paletteHintSidePanel"),
      run: () => runToolInPanel(activeTab, SKILL_ACTION, skill.id)
    })),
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
  skills = await listSkills();

  renderTools(getTab);
  initResultDialog();
  initUpgrade();
  initBlink();
  initPrompt(getTab);
  initSettings();
  initAiSettings();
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
