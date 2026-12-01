import { describe, expect, it } from "vitest";
import { consumeFreeUse } from "@/lib/usage";

const day = "2026-11-29";

describe("consumeFreeUse", () => {
  it("allows one gated use per day, then blocks", () => {
    const first = consumeFreeUse({}, "Daily Brief", { day });
    expect(first.allowed).toBe(true);
    const second = consumeFreeUse(first.usage, "Daily Brief", { day });
    expect(second.allowed).toBe(false);
  });

  it("never limits free tools or Pro users", () => {
    expect(consumeFreeUse({ [day]: { Summarize: 99 } }, "Summarize", { day }).allowed).toBe(true);
    expect(consumeFreeUse({ [day]: { "Daily Brief": 5 } }, "Daily Brief", { day, isPro: true }).allowed).toBe(true);
  });

  it("counts prompt aliases in one bucket", () => {
    const first = consumeFreeUse({}, "Essay Response", { day });
    expect(consumeFreeUse(first.usage, "Answer MCQ", { day }).allowed).toBe(false);
  });

  it("drops previous days so the log stays small", () => {
    const { usage } = consumeFreeUse({ "2026-01-01": { Blink: 1 } }, "Blink", { day });
    expect(Object.keys(usage)).toEqual([day]);
  });
});
