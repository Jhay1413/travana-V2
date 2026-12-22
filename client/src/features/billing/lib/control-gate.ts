import type { BillingOverview } from "../types";

export const VIEW_ONLY_TITLE = "View only while signed in as this agency";

export interface ControlGate {
  disabled: boolean;
  /** Why it is disabled (the tooltip); undefined when the control works. */
  title: string | undefined;
}

export const CANCEL_PENDING_TITLE = "Your plan is set to end. Undo the cancellation first, then you can change your plan.";

/**
 * Same as {@link controlGate}, for the plan chooser's apply buttons: a plan that is set to end cannot be changed (the
 * server refuses with BILLING_CANCEL_PENDING), so the buttons say so up front.
 */
export function planChangeGate(
  o: Pick<BillingOverview, "viewOnly" | "configured" | "billingMode" | "cancelAtPeriodEnd" | "hasSubscription">,
): ControlGate {
  const base = controlGate(o);
  if (base.disabled) return base;
  if (o.hasSubscription && o.cancelAtPeriodEnd) return { disabled: true, title: CANCEL_PENDING_TITLE };
  return base;
}

/**
 * Whether a control that changes something may be used. A Super Admin signed in as the agency can only look, and the
 * controls that talk to Stripe (`needsStripe`) also wait for a Stripe-billed agency on a server where billing is on.
 * Billing details are the one change a Travana-managed agency may still make, so they use the view-only check alone.
 */
export function controlGate(o: Pick<BillingOverview, "viewOnly" | "configured" | "billingMode">, needsStripe = true): ControlGate {
  if (o.viewOnly) return { disabled: true, title: VIEW_ONLY_TITLE };
  if (needsStripe && o.billingMode !== "stripe") return { disabled: true, title: "Your plan is managed by Travana, so changes are made by us." };
  if (needsStripe && !o.configured) return { disabled: true, title: "Online billing isn’t available yet." };
  return { disabled: false, title: undefined };
}
