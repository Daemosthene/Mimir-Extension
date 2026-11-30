// On-device AI with Chrome's built-in models (Gemini Nano): Summarizer, Translator,
// LanguageDetector and the Prompt API (LanguageModel). Stable for extensions from
// Chrome 138. Text processed here never leaves the device and costs nothing.
//
// Only the free tools run on-device; Pro tools always use the cloud.
import { browser } from "wxt/browser";
import type { ChatMessage } from "../history";

export type EngineMode = "auto" | "cloud" | "device";
export type DeviceStatus = "available" | "downloadable" | "downloading" | "unavailable";
export const ENGINE_KEY = "engine";

/** Tools that can run on-device ("Chat" = questions about the page). */
export const DEVICE_TOOLS: ReadonlySet<string> = new Set(["Summarize", "Explain Like I'm 5", "Translate Text", "Definition", "Chat", "Custom"]);

/** Thrown when on-device AI can't handle a request; callers fall back to the cloud. */
export class DeviceUnavailable extends Error {
  constructor(readonly status: DeviceStatus | "error", message = `On-device AI is ${status}`) {
    super(message);
  }
}

// ---- minimal typings for the built-in AI globals -------------------------------
interface Monitor { addEventListener(type: "downloadprogress", cb: (e: { loaded: number }) => void): void }
interface CreateBase { signal?: AbortSignal; monitor?: (m: Monitor) => void }
interface Destroyable { destroy?: () => void }
interface SummarizerLike extends Destroyable { summarizeStreaming(text: string, o?: { signal?: AbortSignal; context?: string }): AsyncIterable<string> }
interface TranslatorLike extends Destroyable { translateStreaming(text: string, o?: { signal?: AbortSignal }): AsyncIterable<string> }
interface DetectorLike extends Destroyable { detect(text: string): Promise<Array<{ detectedLanguage: string; confidence: number }>> }
interface SessionLike extends Destroyable { promptStreaming(text: string, o?: { signal?: AbortSignal }): AsyncIterable<string> }
interface Factory<T, O = object> {
  availability(options?: O): Promise<DeviceStatus>;
  create(options?: O & CreateBase): Promise<T>;
}
interface BuiltInAi {
  Summarizer?: Factory<SummarizerLike, { type?: string; format?: string; length?: string; outputLanguage?: string; sharedContext?: string }>;
  Translator?: Factory<TranslatorLike, { sourceLanguage: string; targetLanguage: string }>;
  LanguageDetector?: Factory<DetectorLike>;
  LanguageModel?: Factory<SessionLike, { initialPrompts?: Array<{ role: string; content: string }>; expectedInputs?: unknown[]; expectedOutputs?: unknown[] }>;
}
const ai = (): BuiltInAi => globalThis as unknown as BuiltInAi;

// The foundation models read and write en/es/ja/de/fr; Mimir's answers are English,
// matching the cloud tools.
const LM_IO = {
  expectedInputs: [{ type: "text", languages: ["en"] }],
  expectedOutputs: [{ type: "text", languages: ["en"] }]
};
const SUMMARIZER_OPTIONS = { type: "key-points", format: "markdown", length: "medium", outputLanguage: "en" };
/** Keeps prompts inside the on-device context window (QuotaExceededError → cloud). */
const DEVICE_INPUT_MAX = 12_000;

const SYSTEM_PROMPTS: Record<string, string> = {
  "Explain Like I'm 5": "Explain the text the user gives you as if teaching a curious 5-year-old. Use simple analogies and short, clear sentences. Answer in English.",
  "Definition": "Define the key terms and concepts in the text the user gives you. For each term, give a brief definition and a short example of its use. Use a Markdown bullet list. Answer in English."
};

export async function getEngineMode(): Promise<EngineMode> {
  const { [ENGINE_KEY]: mode } = await browser.storage.local.get(ENGINE_KEY);
  return mode === "cloud" || mode === "device" ? mode : "auto";
}

/** Resolves to `fallback` if `promise` takes longer than `ms`. */
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: () => T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => resolve(fallback()), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

/** availability() has been seen to never settle on some builds; treat that as unavailable. */
export const AVAILABILITY_TIMEOUT_MS = 3_000;
/** Loading a model that reports "available" should be quick; don't hang the UI if it isn't. */
const CREATE_TIMEOUT_MS = 20_000;

// availability() can be slow (it has stalled the page for seconds in testing), so
// results are cached. Only "downloading" changes on its own; a download started
// from Mimir clears the cache.
const statusCache = new Map<string, { status: DeviceStatus; at: number }>();
const CACHE_MS = 5 * 60_000;
const CACHE_DOWNLOADING_MS = 30_000;

/** Forget cached availability (after a download, or in tests). */
export function clearDeviceStatusCache(): void {
  statusCache.clear();
}

async function availability<T, O>(factory: Factory<T, O> | undefined, options?: O, key = ""): Promise<DeviceStatus> {
  if (!factory) return "unavailable";
  const cacheKey = `${key}:${JSON.stringify(options ?? null)}`;
  const hit = statusCache.get(cacheKey);
  if (hit && Date.now() - hit.at < (hit.status === "downloading" ? CACHE_DOWNLOADING_MS : CACHE_MS)) return hit.status;
  let status: DeviceStatus;
  try {
    status = await withTimeout(factory.availability(options), AVAILABILITY_TIMEOUT_MS, () => "unavailable" as const);
  } catch {
    status = "unavailable";
  }
  statusCache.set(cacheKey, { status, at: Date.now() });
  return status;
}

function create<T, O>(factory: Factory<T, O>, options: O & CreateBase): Promise<T> {
  return withTimeout(factory.create(options), CREATE_TIMEOUT_MS, () => {
    throw new DeviceUnavailable("error", "On-device model took too long to start");
  });
}

/** Whether `action` can run on-device right now. */
export async function deviceStatus(action: string): Promise<DeviceStatus> {
  if (!DEVICE_TOOLS.has(action)) return "unavailable";
  const g = ai();
  if (action === "Summarize") return availability(g.Summarizer, SUMMARIZER_OPTIONS, "summarizer");
  if (action === "Translate Text") return availability(g.LanguageDetector, undefined, "detector");
  return availability(g.LanguageModel, LM_IO, "lm");
}

/** Overall status for settings: the best of the models Mimir uses. */
export async function overallDeviceStatus(): Promise<DeviceStatus> {
  const order: DeviceStatus[] = ["available", "downloading", "downloadable", "unavailable"];
  const all = await Promise.all(["Summarize", "Chat"].map(deviceStatus));
  return order.find((s) => all.includes(s)) ?? "unavailable";
}

/**
 * Starts the model downloads. Must be called from a click (user activation).
 * `onProgress` gets 0–1.
 */
export async function downloadDeviceModels(onProgress: (fraction: number) => void): Promise<DeviceStatus> {
  const g = ai();
  const progress = new Map<string, number>();
  const monitor = (name: string) => (m: Monitor) => m.addEventListener("downloadprogress", (e) => {
    progress.set(name, e.loaded);
    onProgress([...progress.values()].reduce((a, b) => a + b, 0) / progress.size);
  });
  const jobs: Array<Promise<Destroyable>> = [];
  if (g.Summarizer) jobs.push(g.Summarizer.create({ ...SUMMARIZER_OPTIONS, monitor: monitor("s") }));
  if (g.LanguageModel) jobs.push(g.LanguageModel.create({ ...LM_IO, monitor: monitor("lm") }));
  if (g.LanguageDetector) jobs.push(g.LanguageDetector.create({ monitor: monitor("ld") }));
  const results = await Promise.allSettled(jobs);
  for (const r of results) if (r.status === "fulfilled") r.value.destroy?.();
  clearDeviceStatusCache();
  return overallDeviceStatus();
}

/**
 * Chrome has shipped both cumulative and delta streaming chunks; accept either.
 * A chunk that extends what we have is cumulative, anything else is a delta.
 */
export function mergeChunk(accumulated: string, chunk: string): string {
  return accumulated && chunk.startsWith(accumulated) ? chunk : accumulated + chunk;
}

async function collect(stream: AsyncIterable<string>, onChunk: (full: string) => void): Promise<string> {
  let out = "";
  for await (const chunk of stream) {
    out = mergeChunk(out, chunk);
    onChunk(out);
  }
  return out;
}

export interface DeviceRunOptions {
  signal?: AbortSignal;
  onChunk: (full: string) => void;
  /** A skill's instructions (action "Custom"). */
  instructions?: string;
}

/**
 * Runs `action` on-device. Throws DeviceUnavailable when the model isn't ready (or
 * fails), so the caller can use the cloud instead. Never starts a download.
 */
export async function runOnDevice(action: string, text: string, { signal, onChunk, instructions }: DeviceRunOptions): Promise<string> {
  const status = await deviceStatus(action);
  if (status !== "available") throw new DeviceUnavailable(status);
  const input = text.slice(0, DEVICE_INPUT_MAX);
  const g = ai();
  let handle: Destroyable | undefined;
  try {
    if (action === "Summarize") {
      const s = await create(g.Summarizer!, { ...SUMMARIZER_OPTIONS, signal });
      handle = s;
      return await collect(s.summarizeStreaming(input, { signal }), onChunk);
    }
    if (action === "Translate Text") {
      const detector = await create(g.LanguageDetector!, { signal });
      const [top] = await detector.detect(input.slice(0, 2_000));
      detector.destroy?.();
      if (!top || top.confidence < 0.5) throw new DeviceUnavailable("error", "Language not recognised");
      if (top.detectedLanguage === "en") {
        onChunk(input);
        return input;
      }
      const pair = { sourceLanguage: top.detectedLanguage, targetLanguage: "en" };
      if ((await availability(g.Translator, pair, "translator")) !== "available") throw new DeviceUnavailable("downloadable");
      const translator = await create(g.Translator!, { ...pair, signal });
      handle = translator;
      return await collect(translator.translateStreaming(input, { signal }), onChunk);
    }
    const session = await create(g.LanguageModel!, {
      ...LM_IO,
      signal,
      initialPrompts: [{
        role: "system",
        content: action === "Custom" && instructions
          ? `Follow these instructions, applying them to the text the user gives you:\n${instructions}`
          : SYSTEM_PROMPTS[action] ?? "You are Mimir, a helpful reading assistant. Answer in English."
      }]
    });
    handle = session;
    return await collect(session.promptStreaming(input, { signal }), onChunk);
  } catch (err) {
    if ((err as Error).name === "AbortError" || err instanceof DeviceUnavailable) throw err;
    throw new DeviceUnavailable("error", (err as Error).message);
  } finally {
    handle?.destroy?.();
  }
}

/** Multi-turn chat about `context` (page text or a previous result), on-device. */
export async function chatOnDevice(context: string, history: readonly ChatMessage[], question: string, { signal, onChunk }: DeviceRunOptions): Promise<string> {
  if ((await deviceStatus("Chat")) !== "available") throw new DeviceUnavailable("unavailable");
  const g = ai();
  let session: SessionLike | undefined;
  try {
    session = await create(g.LanguageModel!, {
      ...LM_IO,
      signal,
      initialPrompts: [
        {
          role: "system",
          content: `You are Mimir, a helpful reading assistant. Answer questions using the content below. If the answer isn't in it, say so briefly. Answer in English.\n\nContent:\n"""\n${context.slice(0, DEVICE_INPUT_MAX)}\n"""`
        },
        ...history.slice(-8).map((m) => ({ role: m.role, content: m.content }))
      ]
    });
    return await collect(session.promptStreaming(question, { signal }), onChunk);
  } catch (err) {
    if ((err as Error).name === "AbortError" || err instanceof DeviceUnavailable) throw err;
    throw new DeviceUnavailable("error", (err as Error).message);
  } finally {
    session?.destroy?.();
  }
}
