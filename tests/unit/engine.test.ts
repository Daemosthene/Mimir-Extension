import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { runAction, runChat } from "@/lib/ai/engine";
import { clearDeviceStatusCache, mergeChunk } from "@/lib/ai/ondevice";

async function* stream(...chunks: string[]) {
  for (const c of chunks) yield c;
}

/** Installs fake built-in AI globals. */
function installDeviceAi(status: string, { summary = ["- One", "\n- Two"], answer = ["Device ", "answer"] } = {}) {
  const destroy = vi.fn();
  vi.stubGlobal("Summarizer", {
    availability: vi.fn(async () => status),
    create: vi.fn(async () => ({ summarizeStreaming: () => stream(...summary), destroy }))
  });
  vi.stubGlobal("LanguageModel", {
    availability: vi.fn(async () => status),
    create: vi.fn(async () => ({ promptStreaming: () => stream(...answer), destroy }))
  });
  vi.stubGlobal("LanguageDetector", {
    availability: vi.fn(async () => status),
    create: vi.fn(async () => ({ detect: async () => [{ detectedLanguage: "es", confidence: 0.98 }], destroy }))
  });
  vi.stubGlobal("Translator", {
    availability: vi.fn(async () => status),
    create: vi.fn(async () => ({ translateStreaming: () => stream("Hello ", "world"), destroy }))
  });
  return { destroy };
}

function mockServer(text = "Cloud answer") {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(text, { headers: { "content-type": "text/plain" } }));
}

describe("mergeChunk", () => {
  it("accepts delta and cumulative streams", () => {
    expect(["a", "b", "c"].reduce(mergeChunk, "")).toBe("abc");
    expect(["a", "ab", "abc"].reduce(mergeChunk, "")).toBe("abc");
  });
});

describe("engine routing", () => {
  beforeEach(() => {
    fakeBrowser.reset();
    clearDeviceStatusCache();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("runs free tools on-device when the model is ready, without calling the server", async () => {
    const { destroy } = installDeviceAi("available");
    const fetchSpy = mockServer();
    const chunks: string[] = [];
    const out = await runAction("Summarize", "Some text", { onChunk: (c) => chunks.push(c) });
    expect(out).toEqual({ status: "ok", text: "- One\n- Two", engine: "device" });
    expect(chunks.at(-1)).toBe("- One\n- Two");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalled();
  });

  it("translates on-device with language detection", async () => {
    installDeviceAi("available");
    mockServer();
    const out = await runAction("Translate Text", "Hola mundo", { onChunk: () => {} });
    expect(out).toEqual({ status: "ok", text: "Hello world", engine: "device" });
  });

  it("falls back to the cloud when the model isn't downloaded (auto mode)", async () => {
    installDeviceAi("downloadable");
    const fetchSpy = mockServer("From the cloud");
    const out = await runAction("Summarize", "Some text", { onChunk: () => {} });
    expect(out).toEqual({ status: "ok", text: "From the cloud", engine: "cloud" });
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("never uses the cloud in device-only mode", async () => {
    installDeviceAi("downloadable");
    const fetchSpy = mockServer();
    await fakeBrowser.storage.local.set({ engine: "device" });
    const out = await runAction("Explain Like I'm 5", "Some text", { onChunk: () => {} });
    expect(out).toEqual({ status: "device-required", deviceStatus: "downloadable" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends Pro tools to the cloud even when on-device AI is ready", async () => {
    installDeviceAi("available");
    const fetchSpy = mockServer("Polished");
    const out = await runAction("Turn Professional", "hey whats up", { onChunk: () => {} });
    expect(out).toMatchObject({ status: "ok", engine: "cloud" });
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("falls back to the cloud if the on-device model fails mid-request", async () => {
    vi.stubGlobal("Summarizer", {
      availability: async () => "available",
      create: async () => ({ summarizeStreaming: () => { throw new Error("QuotaExceededError"); } })
    });
    mockServer("Cloud rescue");
    const out = await runAction("Summarize", "Long text", { onChunk: () => {} });
    expect(out).toEqual({ status: "ok", text: "Cloud rescue", engine: "cloud" });
  });

  it("treats a model check that never answers as unavailable (seen in real Chromium builds)", async () => {
    vi.stubGlobal("LanguageModel", { availability: () => new Promise(() => {}), create: vi.fn() });
    mockServer("Cloud after timeout");
    const started = Date.now();
    const out = await runChat("Page", [], "Q?", { onChunk: () => {} });
    expect(out).toEqual({ status: "ok", text: "Cloud after timeout", engine: "cloud" });
    expect(Date.now() - started).toBeLessThan(6_000);
  }, 10_000);

  it("respects cloud-only mode", async () => {
    installDeviceAi("available");
    const fetchSpy = mockServer("Cloud");
    await fakeBrowser.storage.local.set({ engine: "cloud" });
    expect(await runAction("Summarize", "x", { onChunk: () => {} })).toMatchObject({ engine: "cloud" });
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("chats on-device for free, and checks the free limit before using the cloud", async () => {
    installDeviceAi("available");
    const allowCloud = vi.fn(async () => false);
    const out = await runChat("Page text", [], "What is it?", { onChunk: () => {}, allowCloud });
    expect(out).toEqual({ status: "ok", text: "Device answer", engine: "device" });
    expect(allowCloud).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
    clearDeviceStatusCache();
    const locked = await runChat("Page text", [], "What is it?", { onChunk: () => {}, allowCloud });
    expect(locked).toEqual({ status: "locked", message: "" });
    expect(allowCloud).toHaveBeenCalledOnce();
  });
});
