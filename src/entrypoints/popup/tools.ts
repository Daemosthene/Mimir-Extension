// The tool list. Clicking a tool opens the side panel and has the background
// read the page and run it there (same path as the right-click menu).
import { browser } from "wxt/browser";
import { openSidePanel } from "@/lib/jobs";
import { send } from "@/lib/messages";
import { POPUP_TOOLS, toolDescription, toolLabel } from "@/lib/tools";
import { byId } from "./dom";
import type { ActiveTab } from "./main";

/** Must run inside a click/key event: opens the side panel before anything async. */
export function runToolInPanel(tab: ActiveTab | null, action: string, skillId?: string): void {
  if (!tab) return;
  const opening = openSidePanel(tab.windowId);
  void opening
    .then(() => send({ type: "runTool", tabId: tab.tabId, action, skillId }))
    .finally(() => window.close());
}

export function renderTools(getTab: () => ActiveTab | null): void {
  const list = byId("buttons");
  for (const tool of POPUP_TOOLS) {
    const wrapper = document.createElement("div");
    wrapper.className = "tool";

    const header = document.createElement("div");
    header.className = "tool-header";

    const button = document.createElement("button");
    button.className = "action-button";
    button.type = "button";
    button.textContent = toolLabel(tool.name);
    button.dataset.action = tool.name;
    button.title = toolDescription(tool.name);
    button.addEventListener("click", () => runToolInPanel(getTab(), tool.name));

    const description = document.createElement("div");
    description.className = "description";
    description.textContent = toolDescription(tool.name);

    header.appendChild(button);
    wrapper.append(header, description);
    list.appendChild(wrapper);
  }
}

/** Opens the prompt editor in a new tab. */
export function openEditor(): void {
  void browser.tabs.create({ url: browser.runtime.getURL("/prompt-editor.html") });
}
