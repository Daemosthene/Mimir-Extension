// @vitest-environment happy-dom
// The bubble runs inside web pages, so model output must never become HTML there.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { BUBBLE_HOST_ID, mountBubble } from "@/bubble/ui";

const MALICIOUS = '<img src=x onerror="window.__pwned=1">Answer & more';
type Reply = (msg: { type: string }) => unknown;

function mockBackground(reply: Reply) {
  return vi.spyOn(fakeBrowser.runtime, "sendMessage").mockImplementation((async (msg: { type: string }) => reply(msg)) as never);
}
const flush = () => new Promise((r) => setTimeout(r, 0));
const shadow = () => document.getElementById(BUBBLE_HOST_ID)!.shadowRoot!;

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = "<p id=t>The mitochondria is the powerhouse of the cell.</p>";
});
afterEach(() => {
  vi.restoreAllMocks();
  document.getElementById(BUBBLE_HOST_ID)?.remove();
});

describe("bubble", () => {
  it("renders 13 labelled tool buttons in a shadow root", () => {
    mountBubble();
    const buttons = shadow().querySelectorAll<HTMLButtonElement>(".tool");
    expect(buttons).toHaveLength(13);
    for (const b of buttons) expect(b.getAttribute("aria-label")).toBeTruthy();
  });

  it("shows model output as text, never as HTML", async () => {
    const calls = mockBackground((msg) => (msg.type === "checkAccess" ? { allowed: true } : { success: true, data: { result: MALICIOUS } }));
    mountBubble();
    shadow().querySelector<HTMLButtonElement>('[data-tool="Summarize"]')!.click();
    await flush();
    await flush();

    type Sent = { type: string; payload?: { body: { text: string } } };
    const proxied = calls.mock.calls.map(([m]) => m as unknown as Sent).find((m) => m.type === "proxy_api_request");
    expect(proxied?.payload?.body.text).toContain("mitochondria");
    const body = shadow().querySelector('[data-ref="body"]')!;
    expect(body.querySelector("img")).toBeNull();
    expect(body.textContent).toContain('<img src=x onerror="window.__pwned=1">Answer & more');
  });

  it("offers an upgrade when the server says the free use is spent", async () => {
    mockBackground((msg) => (msg.type === "checkAccess" ? { allowed: true } : { success: false, status: 403, error: "Limited" }));
    mountBubble();
    shadow().querySelector<HTMLButtonElement>('[data-tool="Turn Professional"]')!.click();
    await flush();
    await flush();
    expect(shadow().querySelector<HTMLButtonElement>('[data-act="upgrade"]')!.hidden).toBe(false);
  });

  it("toggles closed when injected again, and closes on Escape", () => {
    mountBubble();
    mountBubble();
    expect(document.getElementById(BUBBLE_HOST_ID)).toBeNull();
    mountBubble();
    shadow().querySelector(".card")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    expect(document.getElementById(BUBBLE_HOST_ID)).toBeNull();
  });
});
