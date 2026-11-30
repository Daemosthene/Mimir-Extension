import { describe, expect, it } from "vitest";
import { formatPlan, formatPlans } from "@/lib/plans";

describe("formatPlan", () => {
  it("formats monthly, multi-interval and one-time plans", () => {
    expect(formatPlan({ unitAmountCents: 499, currency: "usd", interval: "month", intervalCount: 1 }, "en-US")).toBe("$4.99 / month");
    expect(formatPlan({ unitAmountCents: 1999, currency: "usd", interval: "month", intervalCount: 3 }, "en-US")).toBe("$19.99 / 3 months");
    expect(formatPlan({ unitAmountCents: 2500, currency: "eur", interval: "once" }, "en-US")).toBe("€25.00 one-time");
  });

  it("joins several plans", () => {
    expect(formatPlans([
      { unitAmountCents: 499, currency: "usd", interval: "month" },
      { unitAmountCents: 3999, currency: "usd", interval: "year" }
    ], "en-US")).toBe("$4.99 / month or $39.99 / year");
  });
});
