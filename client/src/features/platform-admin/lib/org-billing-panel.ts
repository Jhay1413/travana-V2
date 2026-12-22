import { MAX_CREDIT_GRANT_POUNDS, type PlatformOrgBilling } from "@shared/billing/platform-admin-billing.contract";

export type CreditParse = { ok: true; pounds: number } | { ok: false; error: string };

/** The amount box (pounds, up to two decimals, at most the per-grant limit) as a number, or the reason it cannot be used. */
export function parseCreditPounds(text: string): CreditParse {
  const cleaned = text.trim().replace(/^£/, "").replace(/,/g, "");
  if (cleaned === "") return { ok: false, error: "Enter an amount in pounds." };
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return { ok: false, error: "Use pounds and pence only, for example 25 or 25.50." };
  const pounds = Number(cleaned);
  if (pounds <= 0) return { ok: false, error: "Enter an amount above £0." };
  if (pounds > MAX_CREDIT_GRANT_POUNDS) return { ok: false, error: `A single credit can be at most £${MAX_CREDIT_GRANT_POUNDS.toLocaleString("en-GB")}.` };
  return { ok: true, pounds };
}

/** Whole pence as money in the invoice's currency: 12000 -> "£120.00". */
export function formatMoney(cents: number, currency: string): string {
  return (cents / 100).toLocaleString("en-GB", { style: "currency", currency: currency.toUpperCase() });
}

/** An ISO time as "18 Dec 2026, 10:05" in UK time; a dash when there is none. */
export function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
}

/** "Managed by Travana" / "Pays through Stripe". */
export function billingModeLabel(mode: PlatformOrgBilling["billingMode"]): string {
  return mode === "stripe" ? "Pays through Stripe" : "Managed by Travana";
}

/** What the access lock means right now, in the Super Admin's words. */
export function lockLabel(view: Pick<PlatformOrgBilling, "locked" | "billingMode">): string {
  if (view.locked) return "Locked: agents cannot sign in, the owner can open Billing";
  return view.billingMode === "stripe" ? "Not locked" : "Never locked (managed by Travana)";
}

/**
 * Which buttons the panel offers. The server enforces every rule; this only keeps the screen from offering what it
 * would refuse.
 */
export function panelActions(view: Pick<PlatformOrgBilling, "billingMode" | "hasLiveSubscription" | "stripeCustomerId" | "stripeSubscriptionId" | "configured">): {
  canSwitchToStripe: boolean;
  canSwitchToManual: boolean;
  /** Why the switch to manual is not offered; null when it is, or when the agency is not in Stripe mode. */
  manualBlockedReason: string | null;
  canResync: boolean;
  canGrantCredit: boolean;
} {
  const stripe = view.billingMode === "stripe";
  return {
    canSwitchToStripe: !stripe && view.configured,
    canSwitchToManual: stripe && !view.hasLiveSubscription,
    manualBlockedReason: stripe && view.hasLiveSubscription ? "It has a live subscription. End it in Stripe first." : null,
    canResync: stripe && view.stripeSubscriptionId !== null && view.configured,
    canGrantCredit: stripe && view.stripeCustomerId !== null && view.configured,
  };
}
