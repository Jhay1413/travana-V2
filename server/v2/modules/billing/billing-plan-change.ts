import type { PlanChangeDirection, PlanChangeTiming } from "@shared/billing/billing-actions.contract";
import type { BillingInterval } from "@shared/billing/billing-account.contract";
import type { Plan } from "@shared/schema";

/** The few plan fields the rules look at. */
export type PlanPrices = Pick<Plan, "code" | "priceCents" | "priceCentsYearly">;

export interface PlanChangeKind {
  /** "unchanged" = the same plan on the same interval (nothing to do). */
  direction: PlanChangeDirection | "unchanged";
  timing: PlanChangeTiming;
}

/** What one billing period of the plan costs before VAT (null = the plan has no yearly price). */
export function periodPriceCents(plan: PlanPrices, interval: BillingInterval): number | null {
  return interval === "year" ? plan.priceCentsYearly : plan.priceCents;
}

/** A year of the plan in pence: twelve monthly payments, or the yearly price. Compared instead of dividing, so no rounding. */
function annualCents(plan: PlanPrices, interval: BillingInterval): number {
  return interval === "year" ? (plan.priceCentsYearly ?? plan.priceCents * 12) : plan.priceCents * 12;
}

/**
 * How a move between two plans/intervals is applied (the agreed rules):
 * - a dearer plan (higher monthly-equivalent price) takes effect now, prorated;
 * - a cheaper plan takes effect at the end of the current period;
 * - the same price on another plan takes effect now (nothing to prorate);
 * - the same plan monthly -> yearly takes effect now, yearly -> monthly at renewal.
 */
export function classifyPlanChange(
  current: PlanPrices,
  currentInterval: BillingInterval,
  target: PlanPrices,
  targetInterval: BillingInterval,
  /**
   * What the subscription's price really charges per period (from Stripe). A grandfathered price differs from the
   * catalogue's, and comparing against the catalogue would call a real upgrade a downgrade (or the reverse). Omitted or
   * null falls back to the catalogue price of the current plan.
   */
  currentActualPeriodCents?: number | null,
): PlanChangeKind {
  if (current.code === target.code) {
    if (currentInterval === targetInterval) return { direction: "unchanged", timing: "immediate" };
    return currentInterval === "month" ? { direction: "cycle_change", timing: "immediate" } : { direction: "cycle_change", timing: "renewal" };
  }
  const from = typeof currentActualPeriodCents === "number" ? (currentInterval === "year" ? currentActualPeriodCents : currentActualPeriodCents * 12) : annualCents(current, currentInterval);
  const to = annualCents(target, targetInterval);
  if (to > from) return { direction: "upgrade", timing: "immediate" };
  if (to < from) return { direction: "downgrade", timing: "renewal" };
  return { direction: "same_price", timing: "immediate" };
}

export interface PlanLimits {
  name: string;
  seatLimit: number | null;
  branchLimit: number | null;
}

/** Why the agency cannot move to the plan: it has more users or branches than the plan allows (an empty list = fine). */
export function planChangeBlockers(target: PlanLimits, usage: { seatsUsed: number; branchesUsed: number }): string[] {
  const reasons: string[] = [];
  if (target.seatLimit !== null && usage.seatsUsed > target.seatLimit) {
    const over = usage.seatsUsed - target.seatLimit;
    reasons.push(`You have ${usage.seatsUsed} users and ${target.name} includes ${target.seatLimit}. Remove ${over} user${over === 1 ? "" : "s"} first.`);
  }
  if (target.branchLimit !== null && usage.branchesUsed > target.branchLimit) {
    const over = usage.branchesUsed - target.branchLimit;
    reasons.push(`You have ${usage.branchesUsed} branches and ${target.name} includes ${target.branchLimit}. Remove ${over} branch${over === 1 ? "" : "es"} first.`);
  }
  return reasons;
}

/**
 * Why a first checkout cannot go ahead: the agency (after an earlier plan ended) has more users or shops than the plan
 * includes. Member removal is not reachable while the agency is locked, so the message points at choosing a plan that fits.
 */
export function checkoutBlockers(target: PlanLimits, usage: { seatsUsed: number; branchesUsed: number }): string[] {
  const facts: string[] = [];
  if (target.seatLimit !== null && usage.seatsUsed > target.seatLimit) facts.push(`You have ${usage.seatsUsed} users and ${target.name} includes ${target.seatLimit}.`);
  if (target.branchLimit !== null && usage.branchesUsed > target.branchLimit) facts.push(`You have ${usage.branchesUsed} shops and ${target.name} includes ${target.branchLimit}.`);
  if (facts.length === 0) return [];
  return [...facts, "Choose a plan that fits your current users and shops, or contact Travana."];
}

/** A calendar-month shift in UTC that never overflows (31 Jan + 1 month = 28/29 Feb). */
export function addMonthsUtc(date: Date, months: number): Date {
  const result = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()));
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return result;
}

/** Midnight UTC of the day containing the date (a pause's restart date, so a retried request sends identical values). */
export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * A key for a Stripe write that is the same for a retry of the same action and different for the next one. Callers pass the
 * account's updatedAt (ms) among the parts: it moves whenever a change is applied, so "A->B, B->A, A->B" never replays the first call.
 */
export function billingIdempotencyKey(action: string, orgId: string, ...parts: (string | number | null)[]): string {
  return ["billing", action, orgId, ...parts.map((p) => (p === null ? "-" : String(p)))].join(":");
}
