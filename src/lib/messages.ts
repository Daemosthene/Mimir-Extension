// Typed runtime messages between extension pages and the background worker.
import { browser } from "wxt/browser";
import type { RewriteStyle } from "./tools";

export type Message =
  | { type: "checkAccess"; tool: string }
  | { type: "verifyPro" }
  | { type: "runTool"; tabId: number; action: string; skillId?: string; youtubeDescription?: boolean }
  /** From the popup: run on the selection, or let the user highlight text first. */
  | { type: "pickText"; tabId: number; action: string; skillId?: string }
  /** From the page's pick banner, once text is highlighted. */
  | { type: "pickedText"; text: string }
  | { type: "cancelPick"; from: "page" | "panel" }
  | { type: "pickWholePage" }
  /** From the side panel: download a PDF it has permission for (the service worker does the fetch). */
  | { type: "fetchPdf"; url: string }
  /** Start "highlight the text yourself" for a tool, with the transcript wording. */
  | { type: "pickHere"; tabId: number; action: string; skillId?: string }
  | { type: "rewrite"; tabId: number; style: RewriteStyle }
  | { type: "setIconByTheme"; theme: string }
  | { type: "openUpgrade"; login?: boolean }

export interface ResponseMap {
  checkAccess: { allowed: boolean };
  verifyPro: { pro: boolean };
  runTool: { ok: boolean; error?: string };
  pickText: { ok: boolean; mode?: "pick" | "ran"; error?: string };
  pickedText: undefined;
  cancelPick: undefined;
  pickWholePage: undefined;
  fetchPdf: { ok: true; base64: string } | { ok: false; error: "permission" | "tooLarge" | "notPdf" | "timeout" | "http"; status?: number };
  pickHere: undefined;
  rewrite: { ok: boolean; text?: string };
  setIconByTheme: undefined;
  openUpgrade: undefined;
}

export function send<M extends Message>(message: M): Promise<ResponseMap[M["type"]]> {
  return browser.runtime.sendMessage(message) as Promise<ResponseMap[M["type"]]>;
}
