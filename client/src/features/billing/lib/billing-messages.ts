import type { PlanCancelScheduled, PlanChangeApplied, PlanChangePreview, PlanPaused } from "../types";
import { formatDayMonth, formatGbp, formatPlanPrice } from "./billing-format";

/**
 * The words of the plan-change confirm step and of the green status bar, in one place so they can be tested.
 * Prices are before VAT, as everywhere on the page ("+ VAT").
 */

function perPeriod(interval: PlanChangePreview["interval"]): string {
  return interval === "year" ? "a year" : "a month";
}

/** "£30.00 + VAT" (pence keep two decimals; a whole-pound recurring price is "£99"). */
function today(cents: number): string {
  return `${formatGbp(cents)} + VAT`;
}

/** " You'll actually be charged £X (VAT included) after your credit and discounts." only when that differs from net + VAT. */
function afterCredit(p: PlanChangePreview): string {
  const full = p.amountDueTodayCents + p.vatTodayCents;
  if (p.payTodayCents === full) return "";
  return ` After your account credit and discounts you’ll actually be charged ${formatGbp(p.payTodayCents)} (VAT included).`;
}

/** The sentence beside "Confirm change". A blocked change explains why it cannot go ahead. */
export function planConfirmText(p: PlanChangePreview): string {
  if (p.blocked) return `You can’t move to ${p.planName} yet. ${p.blockedReasons.join(" ")}`.trim();
  const then = `${formatPlanPrice(p.recurringCents)} + VAT ${perPeriod(p.interval)}`;
  if (p.timing === "renewal") {
    const date = formatDayMonth(p.effectiveAt);
    if (p.direction === "cycle_change") return `Switch to ${p.interval === "year" ? "yearly" : "monthly"} billing from ${date}. You stay on your current plan until then, then pay ${then}.`;
    return `Downgrade to ${p.planName} from ${date}. You keep your current plan until then, then pay ${then}.`;
  }
  if (p.direction === "cycle_change") {
    return `Switch to ${p.interval === "year" ? "yearly" : "monthly"} billing on ${p.planName} now. You’ll pay ${today(p.amountDueTodayCents)} today, then ${then}.${afterCredit(p)}`;
  }
  if (p.direction === "upgrade") {
    return `Upgrade to ${p.planName} now. You’ll pay ${today(p.amountDueTodayCents)} today for the rest of this period, then ${then}.${afterCredit(p)}`;
  }
  return `Switch to ${p.planName} now. You’ll pay ${today(p.amountDueTodayCents)} today, then ${then}.${afterCredit(p)}`;
}

/** The green bar after a plan change went through. */
export function planChangedMessage(a: PlanChangeApplied): string {
  if (a.timing === "renewal") return `Your plan will change to Travana ${a.planName} on ${formatDayMonth(a.effectiveAt)}. Until then nothing changes.`;
  return `You’re now on Travana ${a.planName}. The change shows on your next invoice.`;
}

export function pausedMessage(p: PlanPaused): string {
  return `Plan paused for 1 month. You won’t be charged, and everything restarts on ${formatDayMonth(p.resumesAt)}.`;
}

export function cancelScheduledMessage(c: PlanCancelScheduled): string {
  return `Your plan will end on ${c.endsAt ? formatDayMonth(c.endsAt) : "the last day of your billing period"}. You can change your mind any time before then.`;
}

export function promoAppliedMessage(description: string): string {
  return `${description} applied. It comes off your next invoice.`;
}

export function invoiceEmailedMessage(sentTo: string[]): string {
  return `Invoice sent to ${sentTo.join(", ")}.`;
}

/** What the page says when the owner comes back from Stripe's hosted page (`?checkout=` / `?setup=` in the address). */
export type StripeReturn = { kind: "checkout" | "setup"; result: "success" | "cancel" };

export function parseStripeReturn(search: string): StripeReturn | null {
  const params = new URLSearchParams(search);
  const checkout = params.get("checkout");
  const setup = params.get("setup");
  if (checkout === "success" || checkout === "cancel") return { kind: "checkout", result: checkout };
  if (setup === "success" || setup === "cancel") return { kind: "setup", result: setup };
  return null;
}

/** The address without the return parameters, so a reload does not repeat the message. */
export function withoutStripeReturn(search: string): string {
  const params = new URLSearchParams(search);
  params.delete("checkout");
  params.delete("setup");
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}
