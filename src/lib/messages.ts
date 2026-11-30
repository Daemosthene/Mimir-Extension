// Typed runtime messages between extension pages and the background worker.
import { browser } from "wxt/browser";
import type { RequestBody } from "./tools";

export type Message =
  | { type: "checkAccess"; tool: string }
  | { type: "verifyPro" }
  | { type: "runTool"; tabId: number; action: string }
  | { type: "setIconByTheme"; theme: string }
  | { type: "themeChanged"; theme: string }
  | { type: "proxy_api_request"; payload: { url: string; method?: string; body?: RequestBody & { imageData?: string } } };

export interface ResponseMap {
  checkAccess: { allowed: boolean };
  verifyPro: { pro: boolean };
  runTool: { ok: true };
  setIconByTheme: undefined;
  themeChanged: undefined;
  proxy_api_request: { success: true; data: unknown } | { success: false; error: string };
}

export function send<M extends Message>(message: M): Promise<ResponseMap[M["type"]]> {
  return browser.runtime.sendMessage(message) as Promise<ResponseMap[M["type"]]>;
}
