import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { addHistory, clearHistory, deleteHistory, HISTORY_MAX, listHistory, searchHistory, updateHistory } from "@/lib/history";

const base = { action: "Summarize", input: "Cells make ATP.", result: "- ATP is energy", source: { title: "Cells 101", url: "https://example.test/a", fromSelection: false }, engine: "cloud" as const };

describe("history", () => {
  beforeEach(() => fakeBrowser.reset());

  it("adds newest first and can update, delete and clear", async () => {
    const a = await addHistory(base);
    const b = await addHistory({ ...base, action: "Definition" });
    expect((await listHistory()).map((e) => e.id)).toEqual([b!.id, a!.id]);
    await updateHistory(a!.id, { messages: [{ role: "user", content: "why?" }] });
    expect((await listHistory()).find((e) => e.id === a!.id)?.messages).toHaveLength(1);
    await deleteHistory(b!.id);
    expect(await listHistory()).toHaveLength(1);
    await clearHistory();
    expect(await listHistory()).toEqual([]);
  });

  it("saves nothing when history is turned off", async () => {
    await fakeBrowser.storage.local.set({ historyEnabled: false });
    expect(await addHistory(base)).toBeNull();
    expect(await listHistory()).toEqual([]);
  });

  it("caps the number of entries and trims long input", async () => {
    for (let i = 0; i < HISTORY_MAX + 5; i++) await addHistory({ ...base, input: `entry ${i}` });
    const entries = await listHistory();
    expect(entries).toHaveLength(HISTORY_MAX);
    expect(entries[0]!.input).toBe(`entry ${HISTORY_MAX + 4}`);
    const long = await addHistory({ ...base, input: "x".repeat(10_000) });
    expect(long!.input.length).toBeLessThan(2_100);
  });

  it("searches tool, page title, text and chat, matching every word", async () => {
    const e1 = (await addHistory(base))!;
    const e2 = (await addHistory({ ...base, action: "Translate Text", source: null, input: "Hola mundo", result: "Hello world", messages: [{ role: "user", content: "What about mitochondria?" }] }))!;
    const all = await listHistory();
    expect(searchHistory(all, "cells atp").map((e) => e.id)).toEqual([e1.id]);
    expect(searchHistory(all, "mitochondria").map((e) => e.id)).toEqual([e2.id]);
    expect(searchHistory(all, "traducir", (a) => (a === "Translate Text" ? "Traducir texto" : a)).map((e) => e.id)).toEqual([e2.id]);
    expect(searchHistory(all, "")).toHaveLength(2);
  });
});
