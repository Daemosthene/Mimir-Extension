// Formats ExtensionPay plans for display, e.g. "$4.99 / month".

export interface PlanLike {
  unitAmountCents: number;
  currency: string;
  interval: string; // "month" | "year" | "once" (ExtensionPay also uses null for one-time)
  intervalCount?: number | null;
}

export function formatPlan(plan: PlanLike, locale?: string): string {
  const amount = new Intl.NumberFormat(locale, { style: "currency", currency: plan.currency.toUpperCase() })
    .format(plan.unitAmountCents / 100);
  if (!plan.interval || plan.interval === "once") return `${amount} one-time`;
  const count = plan.intervalCount ?? 1;
  return `${amount} / ${count > 1 ? `${count} ${plan.interval}s` : plan.interval}`;
}

export function formatPlans(plans: readonly PlanLike[], locale?: string): string {
  return plans.map((p) => formatPlan(p, locale)).join(" or ");
}
