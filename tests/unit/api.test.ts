import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { apiFetch, authHeaders, getInstallId, isServerUrl } from "@/lib/api";
import { SERVER_ORIGIN } from "@/lib/config";

describe("api", () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
  });

  it("creates the install ID once and reuses it", async () => {
    const a = await getInstallId();
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(await getInstallId()).toBe(a);
  });

  it("sends the ExtensionPay key and legacy session when present", async () => {
    await fakeBrowser.storage.sync.set({ extensionpay_api_key: "key-123456789" });
    await fakeBrowser.storage.local.set({ checkoutSessionId: "cs_test_abc" });
    const headers = await authHeaders();
    expect(headers["X-Mimir-ExtPay-Key"]).toBe("key-123456789");
    expect(headers["X-Mimir-Session"]).toBe("cs_test_abc");
    expect(headers["X-Mimir-Install"]).toBeTruthy();
  });

  it("only talks to the Mimir server", async () => {
    expect(isServerUrl(`${SERVER_ORIGIN}/api/mimir`)).toBe(true);
    expect(isServerUrl(`${SERVER_ORIGIN}.evil.com/api`)).toBe(false);
    await expect(apiFetch("https://evil.example/x")).rejects.toThrow(/only talks to the Mimir server/);
  });

  it("adds auth headers to server requests", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    await apiFetch(`${SERVER_ORIGIN}/api/mimir`, { method: "POST", headers: { "Content-Type": "application/json" } });
    const init = spy.mock.calls[0]?.[1] as RequestInit;
    const headers = new Headers(init.headers);
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.get("X-Mimir-Install")).toMatch(/^[0-9a-f-]{36}$/);
  });
});
