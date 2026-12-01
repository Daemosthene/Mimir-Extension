// Saved results, kept only in this browser (chrome.storage.local). Users can turn
// saving off and clear everything from settings.
import { browser } from "wxt/browser";
import type { PageSource } from "./jobs";

export type Engine = "device" | "cloud";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface HistoryEntry {
  id: string;
  createdAt: number;
  /** Server action name (or "Chat"). */
  action: string;
  /** The text the tool ran on (trimmed to INPUT_MAX). */
  input: string;
  /** The tool's answer ("" for a chat that started without one). */
  result: string;
  source: PageSource | null;
  engine: Engine;
  /** Follow-up conversation, if any. */
  messages?: ChatMessage[];
  /** For action "Custom": the skill's name and instructions at the time. */
  skill?: { name: string; instructions: string };
}

export const HISTORY_KEY = "history";
export const HISTORY_ENABLED_KEY = "historyEnabled";
export const HISTORY_MAX = 200;
const INPUT_MAX = 2_000;
const RESULT_MAX = 20_000;

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…` : s);

export async function historyEnabled(): Promise<boolean> {
  const { [HISTORY_ENABLED_KEY]: enabled } = await browser.storage.local.get(HISTORY_ENABLED_KEY);
  return enabled !== false; // on by default
}

export async function listHistory(): Promise<HistoryEntry[]> {
  const { [HISTORY_KEY]: entries } = await browser.storage.local.get(HISTORY_KEY);
  return Array.isArray(entries) ? (entries as HistoryEntry[]) : [];
}

async function save(entries: HistoryEntry[]): Promise<void> {
  await browser.storage.local.set({ [HISTORY_KEY]: entries.slice(0, HISTORY_MAX) });
}

/** Adds an entry at the top (newest first). Returns null when history is off. */
export async function addHistory(entry: Omit<HistoryEntry, "id" | "createdAt">): Promise<HistoryEntry | null> {
  if (!(await historyEnabled())) return null;
  const full: HistoryEntry = {
    ...entry,
    input: clip(entry.input, INPUT_MAX),
    result: clip(entry.result, RESULT_MAX),
    id: crypto.randomUUID(),
    createdAt: Date.now()
  };
  await save([full, ...(await listHistory())]);
  return full;
}

export async function updateHistory(id: string, patch: Partial<Omit<HistoryEntry, "id">>): Promise<void> {
  if (!(await historyEnabled())) return;
  const entries = await listHistory();
  const i = entries.findIndex((e) => e.id === id);
  if (i < 0) return;
  entries[i] = { ...entries[i]!, ...patch };
  await save(entries);
}

export async function deleteHistory(id: string): Promise<void> {
  await save((await listHistory()).filter((e) => e.id !== id));
}

export async function clearHistory(): Promise<void> {
  await browser.storage.local.remove(HISTORY_KEY);
}

/** Entries matching every word of `query` (tool, page title/URL, input, result, chat). */
export function searchHistory(entries: readonly HistoryEntry[], query: string, label: (action: string) => string = (a) => a): HistoryEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...entries];
  return entries.filter((e) => {
    const hay = [
      e.action, label(e.action), e.source?.title ?? "", e.source?.url ?? "", e.input, e.result,
      ...(e.messages ?? []).map((m) => m.content)
    ].join("\n").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
