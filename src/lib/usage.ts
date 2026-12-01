// Local free-use counter (one use per gated tool per day). This only drives the
// UI — the server enforces the real limits.
import { browser } from "wxt/browser";
import { gateName, isGated } from "./tools";

/**
 * Checks and records one free use of `action` in chrome.storage.local. Works in
 * any extension context (background, side panel, popup), so pages don't need a
 * round-trip to the background for it.
 */
export async function takeFreeUse(action: string): Promise<boolean> {
  const { usage, isProUser } = await browser.storage.local.get(["usage", "isProUser"]);
  const result = consumeFreeUse((usage as UsageLog | undefined) ?? {}, action, { isPro: isProUser === true });
  if (result.allowed && result.usage !== usage && isGated(action)) await browser.storage.local.set({ usage: result.usage });
  return result.allowed;
}

export type UsageLog = Record<string, Record<string, number>>;

export function today(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Decide whether a tool may run and return the updated log. Old days are
 * dropped so the log never grows without bound.
 */
export function consumeFreeUse(
  usage: UsageLog,
  action: string,
  { isPro = false, day = today() }: { isPro?: boolean; day?: string } = {}
): { allowed: boolean; usage: UsageLog } {
  if (isPro || !isGated(action)) return { allowed: true, usage };
  const bucket = gateName(action);
  const todays = { ...(usage[day] ?? {}) };
  const count = todays[bucket] ?? 0;
  if (count >= 1) return { allowed: false, usage };
  todays[bucket] = count + 1;
  return { allowed: true, usage: { [day]: todays } };
}
