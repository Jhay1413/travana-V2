import { formatDayMonth } from "./billing-format";
import type { BillingOverview } from "../types";

export interface BillingNotice {
  tone: "red" | "amber" | "grey";
  text: string;
  testId: string;
}

/** Which banner (if any) the page shows, from the account's state. */
export function billingNotice(o: Pick<BillingOverview, "configured" | "billingMode" | "status" | "locked" | "pausedUntil">): BillingNotice | null {
  if (o.billingMode === "manual") {
    return { tone: "grey", testId: "banner-billing-managed", text: "Your plan is managed by Travana, so nothing is charged here. Contact us to change it." };
  }
  if (!o.configured) {
    return { tone: "grey", testId: "banner-billing-not-configured", text: "Online billing isn’t available yet. Please contact us." };
  }
  if (o.status === "past_due") {
    return { tone: "amber", testId: "banner-billing-past-due", text: "Your last payment didn’t go through. We’ll try again soon. Update how you pay to keep your team signed in." };
  }
  if (o.status === "unpaid" || o.status === "canceled" || o.locked) {
    return { tone: "red", testId: "banner-billing-locked", text: "Your plan is on hold, so agents can’t sign in. Choose a plan to get your team back in. Your clients, quotes and bookings are kept." };
  }
  if (o.status === "paused") {
    return { tone: "amber", testId: "banner-billing-paused", text: `Your plan is paused${o.pausedUntil ? ` until ${formatDayMonth(o.pausedUntil)}` : ""}. Agents can’t sign in until it restarts.` };
  }
  return null;
}
