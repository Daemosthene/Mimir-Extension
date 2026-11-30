// @vitest-environment happy-dom
// The bubble is injected into web pages, so model output must never become HTML there.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDetachedBubble } from "@/bubble/bubble";

const MALICIOUS = '<img src=x onerror="window.__pwned=1">Answer & more';

function stubChrome(result: string) {
  const sendMessage = vi.fn((_msg: unknown, cb: (r: unknown) => void) => cb({ success: true, data: { result } }));
  vi.stubGlobal("chrome", {
    storage: { local: { get: (_k: string, cb: (v: object) => void) => cb({ theme: "default" }) } },
    runtime: { onMessage: { addListener: () => {} }, sendMessage, lastError: undefined }
  });
  return sendMessage;
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("createDetachedBubble", () => {
  it("shows model output as text, not HTML", async () => {
    const sendMessage = stubChrome(MALICIOUS);
    document.body.innerHTML = "<p>The mitochondria is the powerhouse of the cell.</p>";
    createDetachedBubble();

    const button = document.querySelector<HTMLElement>('.bubble-tool-btn[data-tool="Summarize"]');
    expect(button).toBeTruthy();
    button!.click();
    await new Promise((r) => setTimeout(r, 0));

    expect(sendMessage).toHaveBeenCalled();
    const bubble = document.getElementById("mimir-detached-bubble")!;
    expect(bubble.querySelector("img")).toBeNull();
    expect(bubble.textContent).toContain('<img src=x onerror="window.__pwned=1">Answer & more');
  });
});
