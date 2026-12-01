// The tool tiles and the "this page" card. Clicking a tool opens the side panel and
// has the background read the page and run it there (same path as the right-click menu).
import { browser } from "wxt/browser";
import { t } from "@/lib/i18n";
import { openSidePanel } from "@/lib/jobs";
import { send } from "@/lib/messages";
import type { PageInfo } from "@/lib/page-kind";
import { isGated, TOOL_IDS, toolDescription, toolLabel } from "@/lib/tools";
import { byId } from "./dom";
import { icon, type IconName } from "@/lib/icons";
import type { ActiveTab } from "./main";

/** Must run inside a click/key event: opens the side panel before anything async. */
export function runToolInPanel(tab: ActiveTab | null, action: string, skillId?: string): void {
  if (!tab) return;
  const opening = openSidePanel(tab.windowId);
  void opening
    .then(() => send({ type: "runTool", tabId: tab.tabId, action, skillId }))
    .finally(() => window.close());
}

/**
 * Runs a tool on the selection, or, with nothing selected, lets the user highlight
 * the text first (a banner appears on the page; the side panel waits). Call inside the click.
 */
export function pickInPanel(tab: ActiveTab | null, action: string, skillId?: string): void {
  if (!tab) return;
  const opening = openSidePanel(tab.windowId);
  void opening
    .then(() => send({ type: "pickText", tabId: tab.tabId, action, skillId }))
    .finally(() => window.close());
}

/** Tool groups, in display order. "Enter Prompt" opens the popup's own prompt box. */
export const TOOL_GROUPS: ReadonlyArray<{ titleKey: string; tools: readonly string[] }> = [
  { titleKey: "group_understand", tools: ["Summarize", "Explain Like I'm 5", "Translate Text", "Definition"] },
  { titleKey: "group_study", tools: ["Flashcard Generator", "Socratic Review", "Citation Finder", "Daily Brief"] },
  { titleKey: "group_write", tools: ["Enter Prompt", "Turn Professional", "Upload Image", "AI Detector"] }
];

/** Short label for a tile (falls back to the full tool name). */
function tileLabel(action: string): string {
  const id = TOOL_IDS[action] ?? "";
  const key = `tile_${id}`;
  const label = t(key);
  return label && label !== key ? label : toolLabel(action);
}

export function renderTools(onTool: (action: string) => void): void {
  const container = byId("toolGroups");
  container.replaceChildren();
  for (const group of TOOL_GROUPS) {
    const section = document.createElement("section");
    section.className = "tool-group";
    const title = document.createElement("h2");
    title.className = "group-title";
    title.id = `${group.titleKey}-title`;
    title.textContent = t(group.titleKey);
    section.setAttribute("aria-labelledby", title.id);

    const grid = document.createElement("div");
    grid.className = "tile-grid";
    for (const action of group.tools) {
      const id = TOOL_IDS[action] ?? "";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tile";
      button.dataset.action = action;
      if (action === "Enter Prompt") button.id = "enterPromptBtn";
      button.title = toolDescription(action) || toolLabel(action);
      button.append(icon(id as IconName, 22));
      const label = document.createElement("span");
      label.textContent = tileLabel(action);
      button.append(label);
      if (isGated(action)) {
        const dot = document.createElement("span");
        dot.className = "pro-dot";
        dot.setAttribute("aria-hidden", "true");
        const text = document.createElement("span");
        text.className = "sr-only pro-text";
        text.textContent = ` (${t("planPro")})`;
        button.append(dot, text);
      }
      if (action !== "Enter Prompt") button.addEventListener("click", () => onTool(action));
      grid.append(button);
    }
    section.append(title, grid);
    container.append(section);
  }
}

/** Fills the card that describes the active tab. */
export function renderPageCard(page: PageInfo | null, onSummarize: () => void): void {
  const card = byId("pageCard");
  const kind = page?.kind ?? "restricted";
  card.dataset.kind = kind;
  const iconName: IconName = kind === "youtube" ? "youtube" : kind === "pdf" ? "pdf" : kind === "web" ? "web" : "restricted";
  byId("pageIcon").replaceChildren(icon(iconName, 18, kind === "youtube" ? 2.2 : 1.8));

  const action = byId<HTMLButtonElement>("pageSummarize");
  if (!page || kind === "restricted") {
    byId("pageTitle").textContent = t("pageRestricted");
    byId("pageMeta").textContent = t("pageRestrictedHint");
    action.hidden = true;
    return;
  }
  byId("pageTitle").textContent = page.title;
  byId("pageMeta").textContent =
    kind === "youtube" ? t("pageYouTube") : kind === "pdf" ? `${t("pagePdf")} · ${page.host}` : page.host;
  action.hidden = false;
  action.onclick = onSummarize;
}

/** Opens the prompt editor in a new tab. */
export function openEditor(): void {
  void browser.tabs.create({ url: browser.runtime.getURL("/prompt-editor.html") });
}
