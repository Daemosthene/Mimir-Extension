import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { runAction } from "@/lib/ai/engine";
import { clearDeviceStatusCache } from "@/lib/ai/ondevice";
import { deleteSkill, getSkill, listSkills, saveSkill, SKILLS_MAX, type Skill } from "@/lib/skills";
import { gateName } from "@/lib/tools";

describe("skills storage", () => {
  beforeEach(() => fakeBrowser.reset());

  it("creates, updates and deletes", async () => {
    const created = (await saveSkill({ name: "  Study notes ", instructions: "Make notes." })) as Skill;
    expect(created.name).toBe("Study notes");
    const updated = (await saveSkill({ id: created.id, name: "Study notes", instructions: "Make shorter notes." })) as Skill;
    expect(updated.id).toBe(created.id);
    expect((await getSkill(created.id))?.instructions).toBe("Make shorter notes.");
    await deleteSkill(created.id);
    expect(await listSkills()).toEqual([]);
  });

  it("validates name, instructions, duplicates and the maximum", async () => {
    expect(await saveSkill({ name: " ", instructions: "x" })).toBe("nameRequired");
    expect(await saveSkill({ name: "A", instructions: " " })).toBe("instructionsRequired");
    await saveSkill({ name: "Notes", instructions: "x" });
    expect(await saveSkill({ name: "notes", instructions: "y" })).toBe("duplicateName");
    for (let i = 1; i < SKILLS_MAX; i++) await saveSkill({ name: `S${i}`, instructions: "x" });
    expect(await saveSkill({ name: "One too many", instructions: "x" })).toBe("tooMany");
  });

  it("trims over-long instructions to the server's limit", async () => {
    const s = (await saveSkill({ name: "Long", instructions: "x".repeat(5000) })) as Skill;
    expect(s.instructions.length).toBe(2000);
  });
});

describe("running skills", () => {
  beforeEach(() => {
    fakeBrowser.reset();
    clearDeviceStatusCache();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("counts against Enter Prompt's free use on the cloud", () => {
    expect(gateName("Custom")).toBe("Enter Prompt");
  });

  it("runs on-device with the skill's instructions as the system prompt", async () => {
    const create = vi.fn(async () => ({ promptStreaming: async function* () { yield "Notes!"; }, destroy() {} }));
    vi.stubGlobal("LanguageModel", { availability: async () => "available", create });
    const out = await runAction("Custom", "Some text", { onChunk: () => {}, instructions: "Make study notes." });
    expect(out).toEqual({ status: "ok", text: "Notes!", engine: "device" });
    const options = (create.mock.calls[0] as unknown[])[0] as { initialPrompts: Array<{ content: string }> };
    expect(options.initialPrompts[0]!.content).toContain("Make study notes.");
  });

  it("sends the instructions to the server when using the cloud", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("Cloud notes", { headers: { "content-type": "text/plain" } }));
    const out = await runAction("Custom", "Some text", { onChunk: () => {}, instructions: "Make study notes.", mode: "cloud" });
    expect(out).toMatchObject({ status: "ok", engine: "cloud" });
    const body = JSON.parse(String((fetchSpy.mock.calls[0]![1] as RequestInit).body));
    expect(body).toMatchObject({ action: "Custom", text: "Some text", instructions: "Make study notes.", stream: true });
  });
});
