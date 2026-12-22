import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import type { BillingInterval } from "@shared/billing/billing-account.contract";
import type { StripeConfig } from "../../../config/stripe";
import { AppError } from "../../../utils/error-handler";
import { vatNotConfigured } from "./billing-gateway";
import type {
  BillingGateway,
  CustomerDetailsInput,
  GatewayCheckoutResult,
  GatewayCustomer,
  GatewayEvent,
  GatewayInvoice,
  GatewayInvoicePreview,
  GatewayPaymentMethod,
  GatewayPendingChange,
  GatewayPrice,
  GatewayPromotionCode,
  GatewaySubscription,
  GatewaySubscriptionStatus,
  WriteOptions,
} from "./billing-gateway";

/** The Stripe API version every request is made with. Bump deliberately, after reading the changelog. */
export const STRIPE_API_VERSION = "2026-12-16.endive" as const;

const idOf = (value: string | { id: string } | null | undefined): string | null => {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
};
const dateOf = (seconds: number | null | undefined): Date | null => (typeof seconds === "number" ? new Date(seconds * 1000) : null);
const asRecord = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
const asString = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

function toInterval(value: string | null | undefined): BillingInterval | null {
  return value === "month" || value === "year" ? value : null;
}

const BRAND_LABELS: Record<string, string> = { visa: "Visa", mastercard: "Mastercard", amex: "Amex", american_express: "Amex", discover: "Discover", diners: "Diners", jcb: "JCB", unionpay: "UnionPay" };

function paymentMethodLabel(pm: Stripe.PaymentMethod): string {
  if (pm.type === "card" && pm.card) {
    const brand = BRAND_LABELS[pm.card.brand] ?? "Card";
    return `${brand} ending ${pm.card.last4}`;
  }
  if (pm.type === "bacs_debit" && pm.bacs_debit) return `Bacs Direct Debit ending ${pm.bacs_debit.last4 ?? "****"}`;
  return pm.type;
}

function mapPaymentMethod(pm: Stripe.PaymentMethod): GatewayPaymentMethod {
  return { id: pm.id, type: pm.type, label: paymentMethodLabel(pm), customerId: idOf(pm.customer) };
}

function mapCustomer(c: Stripe.Customer): GatewayCustomer {
  const defaultPm = c.invoice_settings?.default_payment_method;
  return {
    id: c.id,
    name: c.name ?? null,
    email: c.email ?? null,
    defaultPaymentMethodId: idOf(defaultPm ?? null),
    creditCents: -(c.balance ?? 0),
    orgId: asString(c.metadata?.orgId),
  };
}

function mapInvoice(inv: Stripe.Invoice): GatewayInvoice {
  const taxCents = (inv.total_taxes ?? []).reduce((sum, t) => sum + t.amount, 0);
  const sub = inv.parent?.subscription_details?.subscription ?? null;
  return {
    id: inv.id as string,
    customerId: idOf(inv.customer),
    subscriptionId: idOf(sub),
    number: inv.number ?? null,
    status: inv.status ?? "draft",
    periodStart: dateOf(inv.period_start),
    periodEnd: dateOf(inv.period_end),
    issuedAt: dateOf(inv.status_transitions?.finalized_at),
    paidAt: dateOf(inv.status_transitions?.paid_at),
    subtotalCents: inv.subtotal,
    taxCents,
    totalCents: inv.total,
    amountPaidCents: inv.amount_paid,
    currency: inv.currency,
    hostedInvoiceUrl: inv.hosted_invoice_url ?? null,
    invoicePdfUrl: inv.invoice_pdf ?? null,
    attemptCount: inv.attempt_count,
    lines: (inv.lines?.data ?? []).map((l) => ({ description: l.description ?? "", quantity: l.quantity ?? 1, amountCents: l.amount })),
  };
}

/** A declined card (or one that needs the customer present) on an immediate change becomes a 402 the page can show; anything else passes through. */
function paymentFailure(err: unknown): unknown {
  if (err instanceof Stripe.errors.StripeCardError || (err instanceof Stripe.errors.StripeError && err.code === "subscription_payment_intent_requires_action")) {
    return new AppError("We couldn’t take the payment for this change. Please update your payment method and try again.", 402, true, "BILLING_PAYMENT_FAILED");
  }
  return err;
}

function firstItem(sub: Stripe.Subscription): Stripe.SubscriptionItem | null {
  return sub.items?.data?.[0] ?? null;
}

type DiscountParam = { coupon?: string; promotion_code?: string; discount?: string };

/**
 * A phase's discounts as request parameters. `reuse` keeps the existing discount object (same phase); otherwise the
 * promotion code / coupon behind it is named again, so the next phase gets its own discount (a promo survives a downgrade).
 */
function discountParams(phase: Stripe.SubscriptionSchedule.Phase, reuse: boolean): DiscountParam[] {
  const out: DiscountParam[] = [];
  for (const d of phase.discounts ?? []) {
    const promo = idOf(d.promotion_code);
    const coupon = idOf(d.coupon);
    const existing = idOf(d.discount);
    if (reuse && existing) out.push({ discount: existing });
    else if (promo) out.push({ promotion_code: promo });
    else if (coupon) out.push({ coupon });
    else if (existing) out.push({ discount: existing });
  }
  return out;
}

async function pendingFromSchedule(stripe: Stripe, schedule: Stripe.SubscriptionSchedule | null): Promise<GatewayPendingChange | null> {
  if (!schedule || schedule.status !== "active") return null;
  const now = Date.now() / 1000;
  const next = schedule.phases.find((p) => p.start_date > now);
  const priceId = next ? idOf(next.items[0]?.price ?? null) : null;
  if (!next || !priceId) return null;
  const price = await stripe.prices.retrieve(priceId);
  return {
    priceId,
    effectiveAt: new Date(next.start_date * 1000),
    planCode: asString(price.metadata?.planCode),
    interval: toInterval(price.recurring?.interval),
  };
}

function mapSubscription(sub: Stripe.Subscription, schedule: Stripe.SubscriptionSchedule | null, pending: GatewayPendingChange | null): GatewaySubscription {
  const item = firstItem(sub);
  const price = item?.price;
  const pause = sub.pause_collection;
  return {
    id: sub.id,
    customerId: idOf(sub.customer) as string,
    status: sub.status as GatewaySubscriptionStatus,
    priceId: price ? price.id : null,
    unitAmountCents: typeof price?.unit_amount === "number" ? price.unit_amount : null,
    interval: toInterval(price?.recurring?.interval),
    currentPeriodStart: dateOf(item?.current_period_start),
    currentPeriodEnd: dateOf(item?.current_period_end),
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    canceledAt: dateOf(sub.canceled_at),
    paused: pause !== null && pause !== undefined,
    pauseResumesAt: dateOf(pause?.resumes_at ?? null),
    scheduleId: idOf(sub.schedule),
    scheduleCurrentPhaseStart: dateOf(schedule?.current_phase?.start_date),
    pendingChange: pending,
    planCode: asString(price?.metadata?.planCode),
    defaultPaymentMethodId: idOf(sub.default_payment_method),
    latestInvoiceId: idOf(sub.latest_invoice),
    trialEnd: dateOf(sub.trial_end),
  };
}

/** Pulls out the ids the webhook handlers need, whatever the object type. */
export function reduceEvent(event: { id: string; type: string; created: number; data: { object: unknown; previous_attributes?: unknown } }): GatewayEvent {
  const obj = asRecord(event.data.object);
  const kind = asString(obj.object);
  // A detached payment method no longer names its customer; the event keeps the old value.
  const formerCustomer = idOf(asRecord(event.data.previous_attributes).customer as string | { id: string } | null | undefined);
  const parent = asRecord(asRecord(obj.parent).subscription_details);
  return {
    id: event.id,
    type: event.type,
    createdAt: new Date(event.created * 1000),
    objectId: asString(obj.id),
    customerId: kind === "customer" ? asString(obj.id) : (idOf(obj.customer as string | { id: string } | null | undefined) ?? formerCustomer),
    subscriptionId:
      kind === "subscription" ? asString(obj.id) : kind === "invoice" ? idOf(parent.subscription as string | { id: string } | null | undefined) : idOf(obj.subscription as string | { id: string } | null | undefined),
    invoiceId: kind === "invoice" ? asString(obj.id) : null,
    paymentMethodId: kind === "payment_method" ? asString(obj.id) : kind === "mandate" ? idOf(obj.payment_method as string | { id: string } | null | undefined) : null,
    metadataOrgId: asString(asRecord(obj.metadata).orgId),
    payload: JSON.parse(JSON.stringify(event)) as Record<string, unknown>,
  };
}

/**
 * Every Stripe call has a hard time limit and at most one retry: many calls run inside a per-agency database
 * transaction (withOrgLock), so a hung request would otherwise hold a pooled connection indefinitely.
 */
export const STRIPE_TIMEOUT_MS = 15_000;
export const STRIPE_MAX_NETWORK_RETRIES = 1;

/** Stripe's "that doesn't work" answer to a promotion code becomes our friendly 400; anything else passes through. */
export function promoFailure(err: unknown): unknown {
  if (err instanceof Stripe.errors.StripeInvalidRequestError) {
    return new AppError("That code can’t be used on your plan. Check it and try again.", 400, true, "BILLING_PROMO_INVALID");
  }
  return err;
}

/** The invoice preview in our own terms (shared by the "what if I change" and the "what is next" previews). */
function mapPreview(preview: Stripe.Invoice): GatewayInvoicePreview {
  return {
    currency: preview.currency,
    subtotalCents: preview.subtotal,
    totalExcludingTaxCents: preview.total_excluding_tax ?? preview.subtotal,
    taxCents: (preview.total_taxes ?? []).reduce((sum, t) => sum + t.amount, 0),
    totalCents: preview.total,
    amountDueCents: preview.amount_due,
    lines: preview.lines.data.map((l) => ({ description: l.description ?? "", amountCents: l.amount })),
  };
}

export function createStripeGateway(config: StripeConfig): BillingGateway {
  const stripe = new Stripe(config.secretKey, {
    apiVersion: STRIPE_API_VERSION,
    maxNetworkRetries: STRIPE_MAX_NETWORK_RETRIES,
    timeout: STRIPE_TIMEOUT_MS,
    telemetry: false,
    ...(config.apiHost ? { host: config.apiHost } : {}),
    ...(config.apiPort ? { port: config.apiPort } : {}),
    ...(config.apiProtocol ? { protocol: config.apiProtocol } : {}),
  });

  /**
   * The VAT rate every charge carries. Without it a subscription would be created with no VAT at all, so the writes that
   * charge (checkout, immediate change, scheduled change) refuse instead; reads keep working.
   */
  const vatRates = (): string[] => {
    if (!config.vatTaxRateId) throw vatNotConfigured();
    return [config.vatTaxRateId];
  };
  const write = (opts?: WriteOptions, suffix = ""): { idempotencyKey: string } => ({ idempotencyKey: `${opts?.idempotencyKey ?? randomUUID()}${suffix}` });

  async function loadSubscription(id: string): Promise<GatewaySubscription> {
    const sub = await stripe.subscriptions.retrieve(id);
    const scheduleId = idOf(sub.schedule);
    const schedule = scheduleId ? await stripe.subscriptionSchedules.retrieve(scheduleId) : null;
    return mapSubscription(sub, schedule, await pendingFromSchedule(stripe, schedule));
  }

  async function requireItem(subscriptionId: string): Promise<Stripe.SubscriptionItem> {
    const sub = await stripe.subscriptions.retrieve(subscriptionId);
    const item = firstItem(sub);
    if (!item) throw new AppError("The subscription has no plan item", 409, true, "BILLING_SUBSCRIPTION_EMPTY");
    return item;
  }

  return {
    async createCustomer(input, opts) {
      const c = await stripe.customers.create({ name: input.name, email: input.email ?? undefined, metadata: { orgId: input.orgId } }, write(opts));
      return mapCustomer(c);
    },

    async getCustomer(customerId) {
      const c = await stripe.customers.retrieve(customerId);
      if (c.deleted) throw new AppError("Stripe customer was deleted", 409, true, "BILLING_CUSTOMER_DELETED");
      return mapCustomer(c);
    },

    async updateCustomerDetails(customerId, details: CustomerDetailsInput, opts) {
      const hasAddress = ["addressLine1", "addressLine2", "city", "postalCode", "country"].some((k) => k in details);
      const c = await stripe.customers.update(
        customerId,
        {
          ...(details.name !== undefined ? { name: details.name ?? "" } : {}),
          ...(details.email !== undefined ? { email: details.email ?? "" } : {}),
          ...(details.phone !== undefined ? { phone: details.phone ?? "" } : {}),
          ...(hasAddress
            ? { address: { line1: details.addressLine1 ?? "", line2: details.addressLine2 ?? "", city: details.city ?? "", postal_code: details.postalCode ?? "", country: details.country ?? "GB" } }
            : {}),
          ...(details.poNumber !== undefined
            ? { invoice_settings: { custom_fields: details.poNumber ? [{ name: "PO number", value: details.poNumber }] : "" } }
            : {}),
        },
        write(opts),
      );
      if (details.vatNumber !== undefined) {
        const existing = await stripe.customers.listTaxIds(customerId, { limit: 20 });
        const wanted = details.vatNumber?.trim() || null;
        for (const taxId of existing.data) {
          if (taxId.type === "gb_vat" && taxId.value !== wanted) await stripe.customers.deleteTaxId(customerId, taxId.id, undefined, write(opts, `:del-${taxId.id}`));
        }
        if (wanted && !existing.data.some((t) => t.type === "gb_vat" && t.value === wanted)) {
          await stripe.customers.createTaxId(customerId, { type: "gb_vat", value: wanted }, write(opts, ":tax"));
        }
      }
      return mapCustomer(c);
    },

    async createSubscriptionCheckout(input, opts) {
      const vat = vatRates(); // a subscription without VAT must never be created
      const session = await stripe.checkout.sessions.create(
        {
          mode: "subscription",
          customer: input.customerId,
          client_reference_id: input.orgId,
          line_items: [{ price: input.priceId, quantity: 1 }],
          allowed_payment_method_types: input.paymentMethodTypes,
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          metadata: { orgId: input.orgId },
          subscription_data: { default_tax_rates: vat, metadata: { orgId: input.orgId } },
          // Stripe refuses a fixed discount together with the "enter a code" box, so it is one or the other.
          ...(input.promotionCodeId ? { discounts: [{ promotion_code: input.promotionCodeId }] } : { allow_promotion_codes: true }),
        },
        write(opts),
      );
      return { id: session.id, url: session.url };
    },

    async createSetupCheckout(input, opts) {
      const session = await stripe.checkout.sessions.create(
        {
          mode: "setup",
          currency: "gbp",
          customer: input.customerId,
          client_reference_id: input.orgId,
          allowed_payment_method_types: input.paymentMethodTypes,
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          metadata: { orgId: input.orgId },
        },
        write(opts),
      );
      return { id: session.id, url: session.url };
    },

    async getCheckoutSession(sessionId): Promise<GatewayCheckoutResult> {
      const s = await stripe.checkout.sessions.retrieve(sessionId);
      return {
        id: s.id,
        mode: s.mode as GatewayCheckoutResult["mode"],
        status: s.status ?? null,
        customerId: idOf(s.customer),
        subscriptionId: idOf(s.subscription),
        orgId: asString(s.metadata?.orgId) ?? asString(s.client_reference_id),
      };
    },

    async listPaymentMethods(customerId) {
      const [cards, bacs] = await Promise.all([
        stripe.customers.listPaymentMethods(customerId, { type: "card", limit: 20 }),
        stripe.customers.listPaymentMethods(customerId, { type: "bacs_debit", limit: 20 }),
      ]);
      return [...cards.data, ...bacs.data].map(mapPaymentMethod);
    },

    async getPaymentMethod(paymentMethodId) {
      return mapPaymentMethod(await stripe.paymentMethods.retrieve(paymentMethodId));
    },

    async detachPaymentMethod(paymentMethodId, opts) {
      await stripe.paymentMethods.detach(paymentMethodId, undefined, write(opts));
    },

    async setDefaultPaymentMethod(input, opts) {
      await stripe.customers.update(input.customerId, { invoice_settings: { default_payment_method: input.paymentMethodId } }, write(opts));
      if (input.subscriptionId) {
        await stripe.subscriptions.update(input.subscriptionId, { default_payment_method: input.paymentMethodId }, write(opts, ":sub"));
      }
    },

    getSubscription: loadSubscription,

    async changeSubscriptionNow(input, opts) {
      const vat = vatRates(); // refuses before any call to Stripe
      const item = await requireItem(input.subscriptionId);
      try {
        await stripe.subscriptions.update(
          input.subscriptionId,
          {
            items: [{ id: item.id, price: input.newPriceId }],
            proration_behavior: "always_invoice",
            payment_behavior: "error_if_incomplete",
            default_tax_rates: vat,
          },
          write(opts),
        );
      } catch (err) {
        throw paymentFailure(err);
      }
      return loadSubscription(input.subscriptionId);
    },

    async scheduleSubscriptionChange(input, opts) {
      const vat = vatRates(); // refuses before anything is read, released or created
      const sub = await stripe.subscriptions.retrieve(input.subscriptionId);
      const item = firstItem(sub);
      if (!item) throw new AppError("The subscription has no plan item", 409, true, "BILLING_SUBSCRIPTION_EMPTY");
      // A subscription can hold one schedule only: let go of an earlier one (a replaced plan change) first.
      const existingScheduleId = idOf(sub.schedule);
      // Each step has its own key: the release names the schedule it lets go of, create gets a fresh attempt id and the
      // update names the schedule it edits. A step that failed earlier is therefore never replayed from Stripe's cache,
      // and a downgrade that broke half-way can be retried at once.
      if (existingScheduleId) await stripe.subscriptionSchedules.release(existingScheduleId, undefined, write(opts, `:release-${existingScheduleId}`));
      const schedule = await stripe.subscriptionSchedules.create({ from_subscription: input.subscriptionId }, write(opts, `:create-${randomUUID().slice(0, 8)}`));
      try {
        const current = schedule.phases[0];
        const nextPrice = await stripe.prices.retrieve(input.newPriceId);
        const nextInterval = nextPrice.recurring?.interval ?? "month";
        const currentDiscounts = discountParams(current, true);
        const nextDiscounts = discountParams(current, false);
        await stripe.subscriptionSchedules.update(
          schedule.id,
          {
            end_behavior: "release",
            phases: [
              {
                items: [{ price: item.price.id, quantity: 1 }],
                start_date: current.start_date,
                end_date: current.end_date,
                default_tax_rates: vat,
                ...(currentDiscounts.length > 0 ? { discounts: currentDiscounts } : {}),
                ...(current.metadata ? { metadata: current.metadata } : {}),
              },
              {
                items: [{ price: input.newPriceId, quantity: 1 }],
                duration: { interval: nextInterval, interval_count: 1 },
                default_tax_rates: vat,
                ...(nextDiscounts.length > 0 ? { discounts: nextDiscounts } : {}),
                ...(current.metadata ? { metadata: current.metadata } : {}),
              },
            ],
          },
          write(opts, `:update-${schedule.id}`),
        );
      } catch (err) {
        // Do not leave a half-built schedule holding the subscription; the next try starts clean.
        await stripe.subscriptionSchedules.release(schedule.id, undefined, write(opts, `:undo-${schedule.id}`)).catch(() => undefined);
        throw err;
      }
      return schedule.id;
    },

    async releaseSchedule(scheduleId, opts) {
      await stripe.subscriptionSchedules.release(scheduleId, undefined, write(opts));
    },

    async previewInvoice(input): Promise<GatewayInvoicePreview> {
      const item = await requireItem(input.subscriptionId);
      const preview = await stripe.invoices.createPreview({
        customer: input.customerId,
        subscription: input.subscriptionId,
        subscription_details: { items: [{ id: item.id, price: input.newPriceId }], proration_behavior: "always_invoice" },
      });
      return mapPreview(preview);
    },

    async previewRenewal(input): Promise<GatewayInvoicePreview> {
      // No subscription_details: Stripe returns the next invoice as it will really be raised (this price, discounts, credit).
      return mapPreview(await stripe.invoices.createPreview({ customer: input.customerId, subscription: input.subscriptionId }));
    },

    async setCancelAtPeriodEnd(subscriptionId, cancel, opts) {
      await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: cancel }, write(opts));
      return loadSubscription(subscriptionId);
    },

    async pauseCollection(input, opts) {
      await stripe.subscriptions.update(
        input.subscriptionId,
        { pause_collection: { behavior: "void", resumes_at: Math.floor(input.resumesAt.getTime() / 1000) } },
        write(opts),
      );
      return loadSubscription(input.subscriptionId);
    },

    async resumeCollection(subscriptionId, opts) {
      await stripe.subscriptions.update(subscriptionId, { pause_collection: "" }, write(opts));
      return loadSubscription(subscriptionId);
    },

    async findPromotionCode(code): Promise<GatewayPromotionCode | null> {
      let list: Stripe.ApiList<Stripe.PromotionCode>;
      try {
        list = await stripe.promotionCodes.list({ code, active: true, limit: 1, expand: ["data.promotion.coupon"] });
      } catch (err) {
        throw promoFailure(err);
      }
      const promo = list.data[0];
      if (!promo) return null;
      const coupon = promo.promotion.coupon && typeof promo.promotion.coupon !== "string" ? promo.promotion.coupon : null;
      return { id: promo.id, code: promo.code, active: promo.active, percentOff: coupon?.percent_off ?? null, amountOffCents: coupon?.amount_off ?? null, name: coupon?.name ?? null };
    },

    async applyPromotionCode(input, opts) {
      try {
        await stripe.subscriptions.update(input.subscriptionId, { discounts: [{ promotion_code: input.promotionCodeId }] }, write(opts));
      } catch (err) {
        throw promoFailure(err);
      }
      return loadSubscription(input.subscriptionId);
    },

    async getCustomerCreditCents(customerId) {
      const c = await stripe.customers.retrieve(customerId);
      if (c.deleted) return 0;
      return -(c.balance ?? 0);
    },

    async creditCustomer(input, opts) {
      await stripe.customers.createBalanceTransaction(
        input.customerId,
        { amount: -Math.abs(input.amountCents), currency: "gbp", description: input.description },
        write(opts),
      );
    },

    async getInvoice(invoiceId) {
      return mapInvoice(await stripe.invoices.retrieve(invoiceId));
    },

    async listInvoices(customerId, opts) {
      const page = await stripe.invoices.list({ customer: customerId, limit: opts?.limit ?? 24, ...(opts?.startingAfter ? { starting_after: opts.startingAfter } : {}) });
      return { invoices: page.data.map(mapInvoice), hasMore: page.has_more };
    },

    async upsertProduct(input, opts) {
      const fields = { name: input.name, description: input.description ?? undefined, metadata: { planCode: input.planCode } };
      if (input.productId) {
        const p = await stripe.products.update(input.productId, { ...fields, active: true }, write(opts));
        return { id: p.id };
      }
      const p = await stripe.products.create(fields, write(opts));
      return { id: p.id };
    },

    async getPrice(priceId): Promise<GatewayPrice | null> {
      try {
        const p = await stripe.prices.retrieve(priceId);
        const interval = toInterval(p.recurring?.interval);
        if (!interval) return null;
        return { id: p.id, amountCents: p.unit_amount ?? 0, interval, active: p.active };
      } catch (err) {
        if (err instanceof Stripe.errors.StripeInvalidRequestError && err.code === "resource_missing") return null;
        throw err;
      }
    },

    async createPrice(input, opts): Promise<GatewayPrice> {
      const p = await stripe.prices.create(
        {
          product: input.productId,
          unit_amount: input.amountCents,
          currency: input.currency,
          recurring: { interval: input.interval },
          tax_behavior: "exclusive",
          metadata: { planCode: input.planCode },
        },
        write(opts),
      );
      return { id: p.id, amountCents: p.unit_amount ?? input.amountCents, interval: input.interval, active: p.active };
    },

    async archivePrice(priceId, opts) {
      await stripe.prices.update(priceId, { active: false }, write(opts));
    },

    constructEvent(rawBody, signatureHeader) {
      if (!config.webhookSecret) throw new AppError("Online billing is not available yet. Please contact us.", 503, true, "BILLING_NOT_CONFIGURED");
      try {
        return reduceEvent(stripe.webhooks.constructEvent(rawBody, signatureHeader, config.webhookSecret));
      } catch {
        throw new AppError("Invalid webhook signature", 400, true, "INVALID_SIGNATURE");
      }
    },

    reduceStoredEvent(payload) {
      const data = asRecord(payload.data);
      if (typeof payload.id !== "string" || typeof payload.type !== "string" || typeof payload.created !== "number") {
        throw new AppError("Stored webhook event is malformed", 500);
      }
      return reduceEvent({ id: payload.id, type: payload.type, created: payload.created, data: { object: data.object, previous_attributes: data.previous_attributes } });
    },
  };
}
