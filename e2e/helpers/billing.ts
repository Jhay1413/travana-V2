/**
 * Helpers for the agency Billing page specs (e2e/settings/billing-view.spec.ts).
 * A Stripe-mode agency is made in two places: the test database (its billing account row) and the fake Stripe (its customer
 * and invoice); the invoice reaches our local mirror the way it does in production, through a signed webhook.
 */
import "./test-db-env";
import { randomUUID } from "node:crypto";
import { db } from "../../server/v2/config/database";
import { orgBillingAccount, plans, type InsertOrgBillingAccount } from "@shared/schema";
import { fakeStripe } from "./fake-providers";
import { expect } from "./fixtures";
import { postSignedStripeEvent } from "./stripe-webhook";
import { queryRows, seedAgency, unique, type SeededAgency } from "./seed";

export type BillingAccountSeed = Omit<InsertOrgBillingAccount, "id" | "orgId" | "createdAt" | "updatedAt">;

/** Creates (or replaces the details of) the agency's billing account row. */
export async function seedBillingAccount(orgId: string, fields: BillingAccountSeed): Promise<void> {
  await db
    .insert(orgBillingAccount)
    .values({ orgId, ...fields })
    .onConflictDoUpdate({ target: orgBillingAccount.orgId, set: { ...fields, updatedAt: new Date() } });
}

export interface SeededBillingPlan {
  code: string;
  name: string;
  monthlyCents: number;
  yearlyCents: number;
  seatLimit: number;
  monthlyPriceId: string;
  yearlyPriceId: string;
}

/** A public plan with its Stripe prices (also created in the fake). Codes and price ids are unique per call, so specs never clash. */
export async function seedBillingPlan(name: string, monthlyCents: number, seatLimit: number, sortOrder = 0): Promise<SeededBillingPlan> {
  const tag = unique("pl");
  const code = `${name.toLowerCase()}-${tag}`.replace(/[^a-z0-9-]/g, "-").slice(0, 32);
  const yearlyCents = monthlyCents * 10;
  const monthlyPriceId = `price_${tag}_m`;
  const yearlyPriceId = `price_${tag}_y`;
  await db.insert(plans).values({
    code, name, priceCents: monthlyCents, priceCentsYearly: yearlyCents, seatLimit, branchLimit: null, sortOrder,
    stripePriceMonthlyId: monthlyPriceId, stripePriceYearlyId: yearlyPriceId, isPublic: true, isActive: true,
  });
  await fakeStripe.putPrice(monthlyPriceId, monthlyCents, "month", { metadata: { planCode: code } });
  await fakeStripe.putPrice(yearlyPriceId, yearlyCents, "year", { metadata: { planCode: code } });
  return { code, name, monthlyCents, yearlyCents, seatLimit, monthlyPriceId, yearlyPriceId };
}

export interface LiveSubscriptionAgency extends SeededAgency {
  customerId: string;
  subscriptionId: string;
  cardId: string;
}

/**
 * An agency in Stripe mode on a live monthly subscription to `plan`: customer, card and subscription exist in the fake, and a
 * signed `customer.subscription.created` webhook writes the account, the way production learns of it.
 */
export async function seedLiveSubscriptionAgency(plan: SeededBillingPlan): Promise<LiveSubscriptionAgency> {
  const agency = await seedAgency({ plan: plan.code, seatLimit: plan.seatLimit });
  const tag = unique("sub");
  const customerId = `cus_${tag}`;
  const subscriptionId = `sub_${tag}`;
  const cardId = `pm_${tag}_card`;
  await fakeStripe.putPaymentMethod(cardId, customerId);
  await fakeStripe.putCustomer(customerId, { name: agency.orgName, invoice_settings: { default_payment_method: cardId } });
  await fakeStripe.putSubscription(subscriptionId, { customer: customerId, priceId: plan.monthlyPriceId, default_payment_method: cardId });
  await seedBillingAccount(agency.orgId, {
    billingMode: "stripe", stripeCustomerId: customerId, status: "none", defaultPaymentMethodType: "card", defaultPaymentMethodLabel: "Visa ending 4242",
    companyName: `${agency.orgName} Ltd`, addressLine1: "1 High Street", city: "Leeds", postalCode: "LS1 1AA", invoiceEmails: ["accounts@e2e.test"],
  });
  const delivered = await postSignedStripeEvent({ id: `evt_${randomUUID()}`, type: "customer.subscription.created", object: { id: subscriptionId, object: "subscription", customer: customerId } });
  expect(delivered.status, JSON.stringify(delivered.body)).toBe(200);
  return { ...agency, customerId, subscriptionId, cardId };
}

export interface StripeAgency extends SeededAgency {
  customerId: string;
  invoiceNumber: string;
  stripeInvoiceId: string;
  /** Our own billing_invoice row id (what the page and the API use). */
  invoiceId: string;
  pdfUrl: string;
}

/**
 * An agency in Stripe mode with one paid invoice of £120.00 (£100.00 + £20.00 VAT): the customer and invoice exist in the
 * fake Stripe, the account row points at the customer, and a signed `invoice.paid` webhook mirrors the invoice locally.
 */
export async function seedStripeAgencyWithInvoice(): Promise<StripeAgency> {
  const agency = await seedAgency();
  const tag = unique("bill");
  const customerId = `cus_${tag}`;
  const stripeInvoiceId = `in_${tag}`;
  const invoiceNumber = `E2E-${tag.toUpperCase()}`;

  await fakeStripe.putCustomer(customerId, { name: agency.orgName });
  await seedBillingAccount(agency.orgId, {
    billingMode: "stripe",
    stripeCustomerId: customerId,
    status: "active",
    interval: "month",
    defaultPaymentMethodType: "card",
    defaultPaymentMethodLabel: "Visa ending 4242",
    companyName: `${agency.orgName} Ltd`,
    addressLine1: "1 High Street",
    city: "Leeds",
    postalCode: "LS1 1AA",
    vatNumber: "GB123456789",
    invoiceEmails: ["accounts@e2e.test"],
  });
  await fakeStripe.putInvoice(stripeInvoiceId, {
    customer: customerId,
    number: invoiceNumber,
    lines: { data: [{ description: "Travana Starter plan", quantity: 1, amount: 10000 }] },
  });

  const delivered = await postSignedStripeEvent({ id: `evt_${randomUUID()}`, type: "invoice.paid", object: { id: stripeInvoiceId, object: "invoice", customer: customerId } });
  expect(delivered.status, JSON.stringify(delivered.body)).toBe(200);

  const [row] = await queryRows<{ id: string; invoice_pdf_url: string }>(`select id, invoice_pdf_url from billing_invoice where stripe_invoice_id = $1`, [stripeInvoiceId]);
  expect(row, "the webhook should have mirrored the invoice").toBeTruthy();
  return { ...agency, customerId, invoiceNumber, stripeInvoiceId, invoiceId: row!.id, pdfUrl: row!.invoice_pdf_url };
}
