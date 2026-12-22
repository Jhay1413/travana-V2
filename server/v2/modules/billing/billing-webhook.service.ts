import type { ActivityAction } from "@shared/activity-log/activity-log.contract";
import type { OrgBillingAccount } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import { activityLogService } from "../activity-log/activity-log.service";
import { billingRepository } from "./billing.repository";
import { billingLockService } from "./billing-lock.service";
import { billingSyncService } from "./billing-sync.service";
import { stripeWebhookEventRepository } from "./stripe-webhook-event.repository";
import { getBillingGateway, type BillingGateway, type GatewayEvent } from "./stripe/billing-gateway";

export type WebhookOutcome = "processed" | "ignored" | "duplicate" | "failed";

interface Handled {
  action: ActivityAction;
  summary: string;
  metadata?: Record<string, unknown>;
}

/** What a handler decided: it did its work (Handled) or the event does not concern us (a reason string). */
type HandlerResult = Handled | { ignore: string };

/** What one event is handled with. `extras` collects log entries to write once the transaction has committed. */
interface Ctx {
  gateway: BillingGateway;
  event: GatewayEvent;
  account: OrgBillingAccount;
  extras: Handled[];
}

const SUBSCRIPTION_EVENTS = new Set([
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
]);
const INVOICE_EVENTS = new Set([
  "invoice.finalized",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.payment_action_required",
  "invoice.voided",
  "invoice.marked_uncollectible",
]);
const PAYMENT_METHOD_EVENTS = new Set(["payment_method.attached", "payment_method.detached", "mandate.updated"]);

export const HANDLED_EVENT_TYPES: readonly string[] = [
  "checkout.session.completed",
  ...SUBSCRIPTION_EVENTS,
  ...INVOICE_EVENTS,
  "customer.updated",
  ...PAYMENT_METHOD_EVENTS,
];

const ignore = (reason: string): { ignore: string } => ({ ignore: reason });

/** Cache the label of the customer's default payment method (or the first one, or none) on the account. */
async function refreshPaymentMethodCache(gateway: BillingGateway, account: OrgBillingAccount, customerId: string): Promise<string> {
  const customer = await gateway.getCustomer(customerId);
  let method = customer.defaultPaymentMethodId ? await gateway.getPaymentMethod(customer.defaultPaymentMethodId) : null;
  if (!method) method = (await gateway.listPaymentMethods(customerId))[0] ?? null;
  await billingSyncService.applyDefaultPaymentMethod(account.orgId, method ? { type: method.type, label: method.label } : null);
  return method ? method.label : "none";
}

async function syncSubscription(ctx: Ctx, subscriptionId: string): Promise<{ status: string; plan: string | null; superseded: boolean }> {
  const { gateway, account, extras } = ctx;
  // Fetched here, inside the agency's lock, so the state written is the newest Stripe has.
  const sub = await gateway.getSubscription(subscriptionId);
  if (sub.customerId !== account.stripeCustomerId) throw new AppError("Subscription belongs to another customer", 409);
  // A late event about an old, ended subscription must not overwrite the one the agency has now.
  const ended = sub.status === "canceled" || sub.status === "incomplete_expired";
  if (ended && account.stripeSubscriptionId && account.stripeSubscriptionId !== sub.id) {
    return { status: sub.status, plan: account.planCode, superseded: true };
  }
  const result = await billingSyncService.applySubscriptionState(account.orgId, sub);
  if (result.scheduleSpent && sub.scheduleId) {
    await gateway.releaseSchedule(sub.scheduleId);
    await billingSyncService.clearSchedule(account.orgId);
  }
  if (result.seatWarning) {
    extras.push({
      action: "billing.seats.over_limit",
      summary: `${result.seatWarning.used} people use seats but the plan has ${result.seatWarning.limit}`,
      metadata: { used: result.seatWarning.used, limit: result.seatWarning.limit, plan: result.account.planCode },
    });
  }
  return { status: result.account.status, plan: result.account.planCode, superseded: false };
}

async function handleCheckout(ctx: Ctx): Promise<HandlerResult> {
  const { gateway, event, account } = ctx;
  if (!event.objectId) return ignore("checkout session without an id");
  const session = await gateway.getCheckoutSession(event.objectId);
  if (session.orgId && session.orgId !== account.orgId) return ignore("checkout session belongs to another agency");
  if (session.mode === "subscription" && session.subscriptionId) {
    const state = await syncSubscription(ctx, session.subscriptionId);
    return { action: "billing.checkout.completed", summary: "Subscription checkout completed", metadata: { mode: "subscription", status: state.status, plan: state.plan } };
  }
  if (session.mode === "setup") {
    const label = await refreshPaymentMethodCache(gateway, account, account.stripeCustomerId as string);
    return { action: "billing.checkout.completed", summary: "Payment method added", metadata: { mode: "setup", method: label } };
  }
  return ignore(`checkout mode ${session.mode} is not used`);
}

async function handleSubscription(ctx: Ctx): Promise<HandlerResult> {
  const { event } = ctx;
  if (!event.subscriptionId) return ignore("subscription event without an id");
  const state = await syncSubscription(ctx, event.subscriptionId);
  if (state.superseded) return ignore("event is about an ended, replaced subscription");
  const deleted = event.type === "customer.subscription.deleted";
  return {
    action: deleted ? "billing.subscription.canceled" : "billing.subscription.changed",
    summary: deleted ? "Subscription ended" : "Subscription updated",
    metadata: { event: event.type, status: state.status, plan: state.plan },
  };
}

async function handleInvoice(ctx: Ctx): Promise<HandlerResult> {
  const { gateway, event, account } = ctx;
  if (!event.invoiceId) return ignore("invoice event without an id");
  const invoice = await gateway.getInvoice(event.invoiceId);
  if (invoice.customerId !== account.stripeCustomerId) return ignore("invoice belongs to another customer");
  await billingSyncService.upsertInvoice(account.orgId, invoice);
  // The invoice outcome moves the subscription (past_due, unpaid, active again): take its state from Stripe too.
  if (invoice.subscriptionId) await syncSubscription(ctx, invoice.subscriptionId);
  const metadata = { event: event.type, invoice: invoice.number ?? invoice.id, status: invoice.status, totalCents: invoice.totalCents, attempts: invoice.attemptCount };
  switch (event.type) {
    case "invoice.paid":
      return { action: "billing.invoice.paid", summary: `Invoice ${invoice.number ?? ""} paid`.replace("  ", " "), metadata };
    case "invoice.payment_failed":
      return { action: "billing.payment.failed", summary: "A payment failed", metadata };
    case "invoice.payment_action_required":
      return { action: "billing.payment.action_required", summary: "A payment needs confirmation", metadata };
    default:
      return { action: "billing.invoice.updated", summary: `Invoice ${invoice.status}`, metadata };
  }
}

async function handleCustomerUpdated(ctx: Ctx): Promise<HandlerResult> {
  const label = await refreshPaymentMethodCache(ctx.gateway, ctx.account, ctx.account.stripeCustomerId as string);
  return { action: "billing.details.updated", summary: "Billing customer updated", metadata: { event: ctx.event.type, method: label } };
}

async function handlePaymentMethod(ctx: Ctx): Promise<HandlerResult> {
  const label = await refreshPaymentMethodCache(ctx.gateway, ctx.account, ctx.account.stripeCustomerId as string);
  return { action: "billing.payment_method.changed", summary: "Payment method changed", metadata: { event: ctx.event.type, method: label } };
}

/** The customer an event is about; a mandate names only its payment method, so that is looked up. */
async function customerIdOf(gateway: BillingGateway, event: GatewayEvent): Promise<string | null> {
  if (event.customerId) return event.customerId;
  if (event.type === "mandate.updated" && event.paymentMethodId) return (await gateway.getPaymentMethod(event.paymentMethodId)).customerId;
  return null;
}

async function dispatch(ctx: Ctx): Promise<HandlerResult> {
  const { type } = ctx.event;
  if (type === "checkout.session.completed") return handleCheckout(ctx);
  if (SUBSCRIPTION_EVENTS.has(type)) return handleSubscription(ctx);
  if (INVOICE_EVENTS.has(type)) return handleInvoice(ctx);
  if (type === "customer.updated") return handleCustomerUpdated(ctx);
  if (PAYMENT_METHOD_EVENTS.has(type)) return handlePaymentMethod(ctx);
  return ignore("event type is not handled");
}

async function logActivity(orgId: string, event: GatewayEvent, entry: Handled): Promise<void> {
  try {
    await activityLogService.write(
      { orgId },
      { action: entry.action, entityType: "billing", entityId: event.objectId, entityLabel: event.type, summary: entry.summary, metadata: entry.metadata ?? null },
    );
  } catch (err) {
    // The event itself is done; a log failure must not turn it into a failed (and re-run) event.
    console.error("[billing-webhook] activity log write failed:", err);
  }
}

/** Handles an event this caller has claimed. Never throws: a handler failure is recorded and returned as "failed". */
async function handleClaimed(gateway: BillingGateway, event: GatewayEvent): Promise<WebhookOutcome> {
  let orgId: string | null = null;
  try {
    const customerId = await customerIdOf(gateway, event);
    const found = customerId ? await billingRepository.findByStripeCustomerId(customerId) : null;
    if (!found) {
      await stripeWebhookEventRepository.markIgnored(event.id, "unknown customer");
      return "ignored";
    }
    const agencyId = found.orgId;
    orgId = agencyId;
    if (event.metadataOrgId && event.metadataOrgId !== agencyId) {
      await stripeWebhookEventRepository.markIgnored(event.id, "metadata orgId does not match the customer's agency", agencyId);
      return "ignored";
    }

    const extras: Handled[] = [];
    const result = await billingRepository.withOrgLock(agencyId, async () => {
      const account = await billingRepository.findByOrgId(agencyId);
      if (!account) return ignore("agency has no billing account");
      return dispatch({ gateway, event, account, extras });
    });
    // The transaction has committed: the access lock may have changed, so the gate must not serve its cached answer.
    billingLockService.invalidate(agencyId);
    if ("ignore" in result) {
      await stripeWebhookEventRepository.markIgnored(event.id, result.ignore, agencyId);
      return "ignored";
    }
    await stripeWebhookEventRepository.markProcessed(event.id, agencyId);
    await logActivity(agencyId, event, result);
    for (const extra of extras) await logActivity(agencyId, event, extra);
    return "processed";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[billing-webhook] ${event.type} ${event.id} failed:`, message);
    try {
      await stripeWebhookEventRepository.markFailed(event.id, message, orgId);
    } catch (markErr) {
      console.error("[billing-webhook] could not record the failure:", markErr);
    }
    return "failed";
  }
}

export const billingWebhookService = {
  /**
   * One delivery from Stripe. Throws for what Stripe must be told about: 400 (missing or wrong signature) and 503 (billing
   * not configured). After that the outcome is returned: "failed" means the handler broke and the controller answers 5xx
   * so Stripe redelivers; the claim lets a failed (or stuck) event be handled again, while "duplicate" is a delivery of
   * an event that is already done or being handled.
   *
   * Handling runs in one transaction under the agency's advisory lock, so two events for the same agency never write
   * state at the same time, and everything is re-read from Stripe inside that lock.
   */
  async receive(rawBody: Buffer | undefined, signature: string | undefined): Promise<WebhookOutcome> {
    const gateway = await getBillingGateway();
    if (!rawBody || !signature) throw new AppError("Missing webhook signature or body", 400, true, "INVALID_SIGNATURE");
    const event = gateway.constructEvent(rawBody, signature);

    const claimed = await stripeWebhookEventRepository.claim({ id: event.id, type: event.type, payload: event.payload });
    if (!claimed) return "duplicate";
    return handleClaimed(gateway, event);
  },

  /**
   * Handles a stored event again (the nightly reconcile's retry of one that failed, or was left "received" by a crashed
   * worker). It goes through the same claim as a redelivery, so a live delivery and a retry never handle one event twice.
   * The stored payload was verified when it arrived. Never throws for a handler failure.
   */
  async retryStored(stored: { id: string; type: string; payload: Record<string, unknown> }): Promise<WebhookOutcome> {
    const gateway = await getBillingGateway();
    const event = gateway.reduceStoredEvent(stored.payload);
    const claimed = await stripeWebhookEventRepository.claim({ id: stored.id, type: stored.type, payload: stored.payload });
    if (!claimed) return "duplicate";
    return handleClaimed(gateway, event);
  },
};
