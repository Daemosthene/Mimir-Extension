// Popup entry: wires the modules together.
import { browser } from "wxt/browser";
import { PRIVACY_URL } from "@/lib/config";
import { localizeDom, t } from "@/lib/i18n";
import { send } from "@/lib/messages";
import { describePage, type PageInfo } from "@/lib/page-kind";
import { installPaletteShortcut, openPalette, type PaletteItem, type PaletteOptions } from "@/lib/palette";
import { downloadDeviceModels, ENGINE_KEY, getEngineMode, overallDeviceStatus } from "@/lib/ai/ondevice";
import { clearHistory, historyEnabled, HISTORY_ENABLED_KEY } from "@/lib/history";
import { openSidePanel, postJob, type JobInput } from "@/lib/jobs";
import { listSkills, SKILL_ACTION, type Skill } from "@/lib/skills";
import { CUSTOM_ACCENT_KEY, FREE_PACKS, MOTION_KEY, PACK_KEY, PACK_KEYS, PACKS, packIconPaths, watchAppearance, type Appearance } from "@/lib/appearance";
import { getTheme, isHexColor, isThemeKey, THEME_COLORS } from "@/lib/theme";
import { POPUP_TOOLS, toolIcon, toolLabel } from "@/lib/tools";
import { icon } from "@/lib/icons";
import "@/lib/motion.css";
import { askBlink } from "./blink";
import { byId } from "./dom";
import { initPrompt } from "./prompt";
import { initResultDialog } from "./result-dialog";
import { applyPopupAppearance } from "./theme";
import { openEditor, pickInPanel, renderPageCard, renderTools, runToolInPanel } from "./tools";
import { initUpgrade, showUpgrade } from "./upgrade";

export interface ActiveTab {
  tabId: number;
  windowId: number;
}

// Looked up once on open, so click handlers can open the side panel synchronously.
let activeTab: ActiveTab | null = null;
let page: PageInfo | null = null;
let skills: Skill[] = [];
const getTab = () => activeTab;

function showSettings(on: boolean): void {
  byId("toolsView").classList.toggle("active", !on);
  byId("settingsView").classList.toggle("active", on);
  byId(on ? "backToTools" : "openSettings").focus();
}

function initSettings(): void {
  byId("openSettings").addEventListener("click", () => showSettings(true));
  byId("backToTools").addEventListener("click", () => showSettings(false));
  (byId("privacyLink") as HTMLAnchorElement).href = PRIVACY_URL;

  const selector = byId<HTMLSelectElement>("themeSelector");
  const swatches = byId("themeSwatches");
  const markSwatch = (theme: string) =>
    swatches.querySelectorAll<HTMLElement>(".swatch").forEach((s) => s.classList.toggle("selected", s.dataset.theme === theme));
  for (const [key, colour] of Object.entries(THEME_COLORS)) {
    // Mouse shortcut for the select above (which stays the accessible control).
    const dot = document.createElement("span");
    dot.className = "swatch";
    dot.dataset.theme = key;
    dot.style.background = colour;
    dot.addEventListener("click", () => {
      selector.value = key;
      selector.dispatchEvent(new Event("change"));
    });
    swatches.append(dot);
  }
  void getTheme().then((theme) => { selector.value = theme; markSwatch(theme); });
  selector.addEventListener("change", async () => {
    const theme = selector.value;
    if (!isThemeKey(theme)) return;
    markSwatch(theme);
    await browser.storage.local.set({ theme }); // the appearance watcher and the toolbar icon follow
  });
  initProAppearance();
}

// ------------------------------------------------------- Pro appearance settings

let appearance: Appearance | null = null;

function proOnly(): boolean {
  if (appearance?.isPro) return true;
  showUpgrade(t("proThemesPitch"));
  return false;
}

function initProAppearance(): void {
  const grid = byId("packChoices");
  for (const key of PACK_KEYS) {
    const pack = PACKS[key];
    const label = document.createElement("label");
    label.className = "pack";
    label.dataset.pack = key;
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "themePack";
    input.value = key;
    const preview = document.createElement("span");
    preview.className = "pack-preview";
    preview.setAttribute("aria-hidden", "true");
    preview.style.background = pack.bg;
    const side = document.createElement("span");
    side.style.background = pack.surface2;
    const main = document.createElement("span");
    main.style.background = pack.surface;
    main.style.borderLeft = `3px solid ${("accent" in pack && pack.accent) || "#5995f6"}`; // the pack's own accent
    preview.append(side, main);
    const mark = document.createElement("img");
    mark.className = "pack-mark";
    mark.alt = "";
    mark.width = mark.height = 20;
    mark.src = packIconPaths(key)[32] ?? "";
    main.append(mark);
    const name = document.createElement("span");
    name.className = "pack-name";
    const text = document.createElement("span");
    text.className = "pack-label";
    text.textContent = t(`pack_${key}`);
    name.append(text);
    if (!FREE_PACKS.has(key)) {
      const lock = document.createElement("span");
      lock.className = "pro-lock";
      lock.hidden = true;
      lock.append(icon("lock", 13, 2));
      const sr = document.createElement("span");
      sr.className = "sr-only";
      sr.textContent = ` (${t("planPro")})`;
      name.append(lock, sr);
    }
    label.append(input, preview, name);
    input.addEventListener("change", () => {
      if (!FREE_PACKS.has(key) && !proOnly()) {
        syncProAppearance(appearance); // put the selection back
        return;
      }
      void browser.storage.local.set({ [PACK_KEY]: key });
    });
    grid.append(label);
  }

  const colour = byId<HTMLInputElement>("customAccent");
  colour.addEventListener("click", (e) => {
    if (!appearance?.isPro) {
      e.preventDefault();
      proOnly();
    }
  });
  colour.addEventListener("input", () => {
    if (appearance?.isPro && isHexColor(colour.value)) void browser.storage.local.set({ [CUSTOM_ACCENT_KEY]: colour.value });
  });
  byId("customAccentReset").addEventListener("click", () => {
    if (proOnly()) void browser.storage.local.remove(CUSTOM_ACCENT_KEY);
  });

  const motion = byId<HTMLInputElement>("motionToggle");
  motion.addEventListener("change", () => {
    if (!proOnly()) {
      motion.checked = false;
      return;
    }
    void browser.storage.local.set({ [MOTION_KEY]: motion.checked });
  });
}

function syncProAppearance(a: Appearance | null): void {
  appearance = a;
  if (!a) return;
  document.querySelectorAll<HTMLInputElement>("#packChoices input").forEach((input) => { input.checked = input.value === a.packKey; });
  document.querySelectorAll<HTMLElement>(".pro-lock").forEach((lock) => { lock.hidden = a.isPro; });
  const colour = byId<HTMLInputElement>("customAccent");
  if (document.activeElement !== colour) colour.value = a.customAccent ?? a.palette.accent.toLowerCase();
  byId("customAccentReset").hidden = !a.customAccent;
  byId<HTMLInputElement>("motionToggle").checked = a.motion;

  // A custom colour or a Pro pack sets the accent; the Theme color applies to Classic only.
  const overridden = Boolean(a.customAccent) || a.packKey !== "classic";
  byId<HTMLSelectElement>("themeSelector").disabled = overridden;
  byId("themeSwatches").classList.toggle("by-pack", overridden);
  const note = byId("themeColorNote");
  note.hidden = !overridden;
  note.textContent = a.customAccent ? t("themeColorByCustom")
    : overridden ? t("themeColorByPack", t(`pack_${a.packKey}`)) : "";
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

/** Opens the side panel as it is. Call inside the click. */
function openPanelHere(): void {
  void openSidePanel(activeTab?.windowId).finally(() => window.close());
}

/** Opens the side panel on one of its own views. Call inside the click. */
function openPanelView(job: JobInput): void {
  const opening = openSidePanel(activeTab?.windowId); // keep first: needs the gesture
  void opening.then(() => postJob(job)).finally(() => window.close());
}

/** Free or Pro: the header label, the banner and the tiles' Pro dots. */
function showPlan(pro: boolean): void {
  document.body.classList.toggle("is-pro", pro);
  byId("planLabel").textContent = pro ? t("planPro") : t("planFree");
  byId("proBanner").hidden = pro;
}

function paletteItems(): PaletteItem[] {
  const tools: PaletteItem[] = POPUP_TOOLS.map((tool) => ({
    id: tool.name,
    label: toolLabel(tool.name),
    hint: t("paletteHintSidePanel"),
    icon: toolIcon(tool.name),
    run: () => pickInPanel(activeTab, tool.name)
  }));
  return [
    ...tools,
    { id: "prompt", label: toolLabel("Enter Prompt"), icon: "enterPrompt", run: () => byId("enterPromptBtn").click() },
    { id: "chat", label: t("menuChat"), icon: "chat", hint: t("paletteHintSidePanel"), run: () => runToolInPanel(activeTab, "Chat") },
    { id: "history", label: t("history"), icon: "history", hint: t("paletteHintSidePanel"), run: () => openPanelView({ kind: "history" }) },
    { id: "skills", label: t("skillsManage"), icon: "skills", hint: t("paletteHintSidePanel"), run: () => openPanelView({ kind: "skills" }) },
    ...skills.map((skill): PaletteItem => ({
      id: `skill:${skill.id}`, label: skill.name, icon: "custom", hint: t("paletteHintSidePanel"),
      run: () => pickInPanel(activeTab, SKILL_ACTION, skill.id)
    })),
    { id: "editor", label: t("editText"), icon: "editor", run: openEditor },
    { id: "sidepanel", label: t("sidePanel"), icon: "sidePanel", run: openPanelHere },
    { id: "settings", label: t("settings"), icon: "settings", run: () => showSettings(true) },
    { id: "pro", label: t("goPro"), icon: "pro", run: () => showUpgrade(t("upgradePitch")) }
  ];
}

const paletteOptions: PaletteOptions = {
  placeholder: t("searchPlaceholder"),
  ask: { label: (q) => t("paletteAsk", q), icon: "blink", run: (q) => void askBlink(q) }
};

async function init(): Promise<void> {
  localizeDom();
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id !== undefined) activeTab = { tabId: tab.id, windowId: tab.windowId };
  page = tab ? describePage(tab.url, tab.title) : null;
  skills = await listSkills();

  renderTools((action) => pickInPanel(activeTab, action));
  renderPageCard(page, () => runToolInPanel(activeTab, "Summarize"));
  initResultDialog();
  initUpgrade();
  initPrompt(getTab);
  initSettings();
  initAiSettings();
  byId("openPalette").addEventListener("click", () => openPalette(paletteItems(), paletteOptions));
  byId("proBannerBtn").addEventListener("click", () => showUpgrade(t("upgradePitch")));
  byId("editTextBtn").addEventListener("click", openEditor);
  byId("historyBtn").addEventListener("click", () => openPanelView({ kind: "history" }));
  byId("skillsBtn").addEventListener("click", () => openPanelView({ kind: "skills" }));
  byId("sidePanelBtn").addEventListener("click", openPanelHere);
  installPaletteShortcut(paletteItems, paletteOptions);

  watchAppearance(document.documentElement, (a) => {
    applyPopupAppearance(a);
    syncProAppearance(a);
  });
  const { isProUser } = await browser.storage.local.get("isProUser");
  showPlan(isProUser === true);
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.isProUser) showPlan(changes.isProUser.newValue === true);
  });

  // Refresh Pro status each time the popup opens (the background does the work).
  void send({ type: "verifyPro" }).then(({ pro }) => {
    showPlan(pro);
    if (pro) byId("mimir-upgrade-modal").hidden = true;
  }).catch(() => {});
}

void init();
