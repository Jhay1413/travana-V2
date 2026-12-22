import type { OrgBillingAccount, Plan } from "@shared/schema";

/** The Stripe price the agency pays today (null when the plan has not been synced to Stripe). */
export function currentPriceId(plan: Pick<Plan, "stripePriceMonthlyId" | "stripePriceYearlyId">, account: Pick<OrgBillingAccount, "interval">): string | null {
  return account.interval === "year" ? plan.stripePriceYearlyId : plan.stripePriceMonthlyId;
}
