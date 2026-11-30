// Typed runtime messages between extension pages and the background worker.
import { browser } from "wxt/browser";
import type { RequestBody, RewriteStyle } from "./tools";

export type Message =
  | { type: "checkAccess"; tool: string }
  | { type: "verifyPro" }
  | { type: "runTool"; tabId: number; action: string; skillId?: string }
  | { type: "rewrite"; tabId: number; style: RewriteStyle }
  | { type: "setIconByTheme"; theme: string }
  | { type: "openUpgrade"; login?: boolean }
  | { type: "proxy_api_request"; payload: { url: string; method?: string; body?: RequestBody & { imageData?: string } } };

export interface ResponseMap {
  checkAccess: { allowed: boolean };
  verifyPro: { pro: boolean };
  runTool: { ok: boolean; error?: string };
  rewrite: { ok: boolean; text?: string };
  setIconByTheme: undefined;
  openUpgrade: undefined;
  proxy_api_request: { success: true; data: unknown } | { success: false; error: string; status: number };
}

export function send<M extends Message>(message: M): Promise<ResponseMap[M["type"]]> {
  return browser.runtime.sendMessage(message) as Promise<ResponseMap[M["type"]]>;
}
