// Chooses where a request runs: on this device (free, private) or Mimir's server.
//   auto   → on-device when the model is ready, otherwise cloud
//   device → on-device only; never sends text to the cloud
//   cloud  → always the server
import type { ChatMessage, Engine } from "../history";
import { chatPrompt, runCloud } from "./cloud";
import { chatOnDevice, DEVICE_TOOLS, DeviceUnavailable, getEngineMode, runOnDevice, type DeviceStatus } from "./ondevice";

export type RunOutcome =
  | { status: "ok"; text: string; engine: Engine }
  | { status: "locked"; message: string }
  | { status: "error"; message: string; engine: Engine }
  | { status: "device-required"; deviceStatus: DeviceStatus | "error" };

export interface RunOptions {
  signal?: AbortSignal;
  onChunk: (full: string) => void;
  /** Called before using the cloud for a gated action; false → locked. */
  allowCloud?: () => Promise<boolean>;
  /** Overrides the saved setting (tests, retries). */
  mode?: "auto" | "cloud" | "device";
  /** A skill's instructions (action "Custom"). */
  instructions?: string;
}

async function viaDevice(attempt: () => Promise<string>, mode: string): Promise<RunOutcome | null> {
  try {
    return { status: "ok", text: await attempt(), engine: "device" };
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    if (!(err instanceof DeviceUnavailable)) throw err;
    if (mode === "device") return { status: "device-required", deviceStatus: err.status };
    return null; // fall back to the cloud
  }
}

async function viaCloud(action: string, text: string, options: RunOptions): Promise<RunOutcome> {
  if (options.allowCloud && !(await options.allowCloud())) return { status: "locked", message: "" };
  const result = await runCloud(action, text, options);
  if (result.status === "ok") return { ...result, engine: "cloud" };
  if (result.status === "locked") return result;
  return { ...result, engine: "cloud" };
}

export async function runAction(action: string, text: string, options: RunOptions): Promise<RunOutcome> {
  const mode = options.mode ?? (await getEngineMode());
  if (mode !== "cloud" && DEVICE_TOOLS.has(action)) {
    const outcome = await viaDevice(() => runOnDevice(action, text, options), mode);
    if (outcome) return outcome;
  }
  return viaCloud(action, text, options);
}

export async function runChat(context: string, history: readonly ChatMessage[], question: string, options: RunOptions): Promise<RunOutcome> {
  const mode = options.mode ?? (await getEngineMode());
  if (mode !== "cloud") {
    const outcome = await viaDevice(() => chatOnDevice(context, history, question, options), mode);
    if (outcome) return outcome;
  }
  return viaCloud("Enter Prompt", chatPrompt(context, history, question), options);
}
