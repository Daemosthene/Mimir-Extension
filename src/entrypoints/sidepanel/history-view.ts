// History list rendering (search, open, delete).
import type { HistoryEntry } from "@/lib/history";
import { t } from "@/lib/i18n";
import { icon } from "@/lib/icons";
import { toolLabel } from "@/lib/tools";

export function entryTitle(entry: HistoryEntry): string {
  if (entry.skill) return entry.skill.name;
  return entry.action === "Chat" ? t("chatTitle") : toolLabel(entry.action);
}

function when(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function snippet(entry: HistoryEntry): string {
  const lastAnswer = [...(entry.messages ?? [])].reverse().find((m) => m.role === "assistant")?.content;
  return (entry.source?.title || entry.result || lastAnswer || entry.input)
    .replace(/[#*_`>]+/g, "") // drop Markdown syntax for the preview
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function renderHistoryList(
  list: HTMLElement,
  entries: readonly HistoryEntry[],
  { onOpen, onDelete }: { onOpen: (e: HistoryEntry) => void; onDelete: (e: HistoryEntry) => void }
): void {
  list.replaceChildren(...entries.map((entry) => {
    const li = document.createElement("li");
    li.className = "history-item";

    const open = document.createElement("button");
    open.type = "button";
    open.className = "history-open";
    const title = document.createElement("strong");
    title.textContent = `${entryTitle(entry)}${entry.engine === "device" ? " · " + t("engineDeviceShort") : ""}`;
    const sub = document.createElement("span");
    sub.className = "sub";
    sub.textContent = snippet(entry);
    const time = document.createElement("span");
    time.className = "sub time";
    time.textContent = when(entry.createdAt);
    open.append(title, sub, time);
    open.addEventListener("click", () => onOpen(entry));

    const del = document.createElement("button");
    del.type = "button";
    del.className = "history-delete";
    del.append(icon("trash", 16));
    const label = t("historyDeleteItem", entryTitle(entry));
    del.setAttribute("aria-label", label);
    del.title = label;
    del.addEventListener("click", () => onDelete(entry));

    li.append(open, del);
    return li;
  }));
}
