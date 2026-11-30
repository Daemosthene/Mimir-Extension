// Cloud requests to Mimir's server, streaming when the server streams.
import { apiFetch, friendlyError } from "../api";
import { API_URL } from "../config";
import type { ChatMessage } from "../history";
import { t } from "../i18n";
import { buildRequestBody } from "../tools";

export type CloudOutcome =
  | { status: "ok"; text: string }
  | { status: "locked"; message: string }
  | { status: "error"; message: string };

export async function runCloud(action: string, text: string, { signal, onChunk, instructions }: { signal?: AbortSignal; onChunk: (full: string) => void; instructions?: string }): Promise<CloudOutcome> {
  try {
    const res = await apiFetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildRequestBody(action, text, { stream: true, instructions })),
      signal
    });
    if (res.status === 403) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      return { status: "locked", message: data.error ?? "" };
    }
    if ((res.headers.get("content-type") ?? "").includes("application/json")) {
      // Errors, and tools the server doesn't stream (AI Detector, reminders)
      const data = (await res.json()) as { result?: string; error?: string };
      if (!res.ok || data.error) return { status: "error", message: data.error || t("msgRequestFailed", res.status) };
      onChunk(data.result || "");
      return { status: "ok", text: data.result || "" };
    }
    if (!res.ok || !res.body) return { status: "error", message: t("msgRequestFailed", res.status) };

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let out = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      out += decoder.decode(value, { stream: true });
      onChunk(out);
    }
    return { status: "ok", text: out };
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    return { status: "error", message: friendlyError(err) };
  }
}

/** The server is single-turn, so a chat is sent as one prompt with the context and prior turns. */
export function chatPrompt(context: string, history: readonly ChatMessage[], question: string): string {
  const turns = history.slice(-6).map((m) => `${m.role === "user" ? "User" : "Mimir"}: ${m.content}`).join("\n\n");
  return [
    "Answer the user's latest question using the content below. If the answer isn't in it, say so briefly.",
    `Content:\n"""\n${context.slice(0, 20_000)}\n"""`,
    turns ? `Conversation so far:\n${turns}` : "",
    `User: ${question}`
  ].filter(Boolean).join("\n\n");
}
