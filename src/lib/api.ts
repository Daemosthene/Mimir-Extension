// Requests to the Mimir server. Every call carries the install ID and, when the
// user has one, the ExtensionPay key, so the server decides who is Pro.
import { browser } from "wxt/browser";
import { SERVER_ORIGIN } from "./config";

export async function getInstallId(): Promise<string> {
  const { installId } = await browser.storage.local.get("installId");
  if (typeof installId === "string" && installId) return installId;
  const id = crypto.randomUUID();
  await browser.storage.local.set({ installId: id });
  return id;
}

/** ExtPay.js stores its key in storage.sync, falling back to storage.local. */
async function getExtpayKey(): Promise<string | null> {
  for (const area of [browser.storage.sync, browser.storage.local]) {
    try {
      const { extensionpay_api_key: key } = await area.get("extensionpay_api_key");
      if (typeof key === "string" && key) return key;
    } catch {
      // storage.sync can throw when sync is disabled; try local
    }
  }
  return null;
}

export async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "X-Mimir-Install": await getInstallId() };
  const extpayKey = await getExtpayKey();
  if (extpayKey) headers["X-Mimir-ExtPay-Key"] = extpayKey;
  // Legacy: Stripe subscribers from before ExtensionPay
  const { checkoutSessionId } = await browser.storage.local.get("checkoutSessionId");
  if (typeof checkoutSessionId === "string" && checkoutSessionId) headers["X-Mimir-Session"] = checkoutSessionId;
  return headers;
}

export function isServerUrl(url: string): boolean {
  return url.startsWith(`${SERVER_ORIGIN}/`);
}

/** fetch() for Mimir's server only; adds auth headers. */
export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!isServerUrl(url)) throw new Error(`apiFetch only talks to the Mimir server, not ${url}`);
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(await authHeaders())) headers.set(k, v);
  return fetch(url, { ...init, headers });
}

/** Turns fetch/network failures into a sentence a user can act on. */
export function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (typeof navigator !== "undefined" && !navigator.onLine) return "You're offline. Check your connection and try again.";
  if (/Failed to fetch|NetworkError/i.test(message)) return "Couldn't reach Mimir. Check your connection and try again.";
  return message || "Something went wrong. Please try again.";
}
