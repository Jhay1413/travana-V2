import "../helpers/test-db-env";
import { randomUUID } from "node:crypto";
import { signIn } from "../helpers/deals";
import { seedBillingPlan, seedLiveSubscriptionAgency, type LiveSubscriptionAgency, type SeededBillingPlan } from "../helpers/billing";
import { fakeStripe } from "../helpers/fake-providers";
import { expect, test } from "../helpers/fixtures";
import { queryRows, seedAgency, seedPlatformAdmin } from "../helpers/seed";
import { postSignedStripeEvent } from "../helpers/stripe-webhook";

/**
 * The Super Admin's Billing tab on an agency's page (Phase 6): status and Stripe ids, Resync, Grant credit, the billing-mode
 * switch rules and the plan switch for a Stripe agency. Everything Stripe-side goes to the loopback fake. Written, not run
 * here (WRITTEN, NOT RUN in docs/e2e-test-coverage.md).
 */

const ADMIN = "/api/v2/platform-admin";

interface ErrorBody {
  code?: string;
  message?: string;
}

async function openBillingTab(page: import("@playwright/test").Page, orgId: string): Promise<void> {
  await page.goto(`/platform-admin/organizations/${orgId}`);
  await page.getByTestId("tab-billing").click();
  await expect(page.getByTestId("panel-org-billing")).toBeVisible();
}

async function auditActions(orgId: string): Promise<string[]> {
  const rows = await queryRows<{ action: string }>(`select action from admin_audit_log where target_org_id = $1 order by created_at`, [orgId]);
  return rows.map((r) => r.action);
}

async function moveSubscription(agency: LiveSubscriptionAgency, plan: SeededBillingPlan, status: string, webhook: boolean): Promise<void> {
  await fakeStripe.putSubscription(agency.subscriptionId, { customer: agency.customerId, priceId: plan.monthlyPriceId, default_payment_method: agency.cardId, status });
  if (!webhook) return;
  const delivered = await postSignedStripeEvent({
    id: `evt_${randomUUID()}`,
    type: "customer.subscription.updated",
    object: { id: agency.subscriptionId, object: "subscription", customer: agency.customerId },
  });
  expect(delivered.status, JSON.stringify(delivered.body)).toBe(200);
}

test.describe("super admin org billing panel", () => {
  test("shows mode, status, plan, period, lock, Stripe ids with test-dashboard links, last sync and the mirrored invoices", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    const platform = await seedPlatformAdmin();
    await fakeStripe.putInvoice(`in_${agency.subscriptionId}`, { customer: agency.customerId, subscription: agency.subscriptionId, number: `E2E-${agency.subscriptionId}` });
    expect(
      (await postSignedStripeEvent({ id: `evt_${randomUUID()}`, type: "invoice.paid", object: { id: `in_${agency.subscriptionId}`, object: "invoice", customer: agency.customerId } })).status,
    ).toBe(200);

    await signIn(page, platform.email);
    await openBillingTab(page, agency.orgId);

    await expect(page.getByTestId("text-billing-mode")).toHaveText("Pays through Stripe");
    await expect(page.getByTestId("text-billing-status")).toHaveText("active");
    await expect(page.getByTestId("text-billing-plan")).toContainText(plan.code);
    await expect(page.getByTestId("text-billing-plan")).toContainText("monthly");
    await expect(page.getByTestId("text-billing-cancel")).toHaveText("No");
    await expect(page.getByTestId("text-billing-lock")).toHaveText("Not locked");
    await expect(page.getByTestId("text-billing-last-synced")).not.toHaveText("—");
    await expect(page.getByTestId("link-stripe-customer")).toHaveText(new RegExp(agency.customerId));
    // The key is an sk_test_e2e_ one, so the links go to the TEST dashboard; the key itself is never sent to the page.
    await expect(page.getByTestId("link-stripe-customer")).toHaveAttribute("href", `https://dashboard.stripe.com/test/customers/${agency.customerId}`);
    await expect(page.getByTestId("link-stripe-subscription")).toHaveAttribute("href", `https://dashboard.stripe.com/test/subscriptions/${agency.subscriptionId}`);
    await expect(page.getByTestId("table-billing-invoices")).toContainText(`E2E-${agency.subscriptionId}`);

    const api = await page.request.get(`${ADMIN}/organizations/${agency.orgId}/billing`);
    expect(api.status()).toBe(200);
    expect(await api.text()).not.toContain("sk_test");
  });

  test("Resync from Stripe pulls what Stripe says now (a missed webhook), locks the agency and is audited", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    const platform = await seedPlatformAdmin();
    // Stripe moved to unpaid but no webhook arrived: our account still says active.
    await moveSubscription(agency, plan, "unpaid", false);
    const [before] = await queryRows<{ status: string; locked_at: Date | null }>(`select status, locked_at from org_billing_account where org_id = $1`, [agency.orgId]);
    expect(before).toMatchObject({ status: "active", locked_at: null });

    await signIn(page, platform.email);
    await openBillingTab(page, agency.orgId);
    await expect(page.getByTestId("text-billing-status")).toHaveText("active");
    await page.getByTestId("button-resync-billing").click();
    await expect(page.getByTestId("text-billing-action-ok")).toContainText("Synced from Stripe: unpaid");
    await expect(page.getByTestId("text-billing-action-ok")).toContainText("now locked");
    await expect(page.getByTestId("text-billing-status")).toHaveText("unpaid");
    await expect(page.getByTestId("text-billing-lock")).toContainText("Locked");

    const [after] = await queryRows<{ status: string; locked_at: Date | null }>(`select status, locked_at from org_billing_account where org_id = $1`, [agency.orgId]);
    expect(after!.status).toBe("unpaid");
    expect(after!.locked_at).not.toBeNull();
    expect(await auditActions(agency.orgId)).toContain("org.billing.resync");
  });

  test("Grant credit sends a balance credit to Stripe once, validates the amount, and is audited", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);
    await openBillingTab(page, agency.orgId);

    await page.getByTestId("button-grant-credit").click();
    await expect(page.getByTestId("dialog-grant-credit")).toBeVisible();
    // Nothing leaves the page for a bad amount or a missing reason.
    await page.getByTestId("input-credit-amount").fill("1000.01");
    await page.getByTestId("input-credit-reason").fill("Goodwill");
    await page.getByTestId("button-confirm-credit").click();
    await expect(page.getByTestId("text-credit-error")).toContainText("at most £1,000");
    await page.getByTestId("input-credit-amount").fill("12.345");
    await page.getByTestId("button-confirm-credit").click();
    await expect(page.getByTestId("text-credit-error")).toContainText("pounds and pence");
    await page.getByTestId("input-credit-amount").fill("25.50");
    await page.getByTestId("input-credit-reason").fill("");
    await page.getByTestId("button-confirm-credit").click();
    await expect(page.getByTestId("text-credit-error")).toContainText("reason");
    const balanceWrites = async () => (await fakeStripe.writes()).filter((c) => c.path === `/v1/customers/${agency.customerId}/balance_transactions`);
    expect(await balanceWrites()).toHaveLength(0);

    await page.getByTestId("input-credit-reason").fill("Goodwill after an outage");
    await page.getByTestId("button-confirm-credit").click();
    await expect(page.getByTestId("text-billing-action-ok")).toContainText("Added £25.50 credit");

    const writes = await balanceWrites();
    expect(writes).toHaveLength(1);
    const body = writes[0]!.body as { amount: string | number; description: string };
    expect(Number(body.amount)).toBe(-2550); // Stripe's sign: negative = in the customer's favour
    expect(body.description).toContain("Goodwill after an outage");
    expect(writes[0]!.idempotencyKey).toContain(`billing:credit:${agency.orgId}:`);
    expect(await auditActions(agency.orgId)).toContain("org.billing.credit");

    // The API enforces the same limits (the page is not the only door).
    const post = (data: Record<string, unknown>) => page.request.post(`${ADMIN}/organizations/${agency.orgId}/billing/credit`, { data });
    for (const amountPounds of [0, -5, 1000.01, 5000]) {
      expect((await post({ amountPounds, reason: "Too much", requestId: randomUUID() })).status(), `amount ${amountPounds}`).toBe(400);
    }
    expect(await balanceWrites()).toHaveLength(1);
    // A retry with the same request id reaches Stripe with the same idempotency key (so Stripe credits once).
    const requestId = randomUUID();
    expect((await post({ amountPounds: 5, reason: "Retry safe", requestId })).status()).toBe(200);
    expect((await post({ amountPounds: 5, reason: "Retry safe", requestId })).status()).toBe(200);
    const keys = (await balanceWrites()).map((c) => c.idempotencyKey).filter((k) => k?.endsWith(requestId));
    expect(new Set(keys).size).toBe(1);
  });

  test("billing mode: manual to Stripe charges nothing; Stripe back to manual is refused while a subscription is live", async ({ page }) => {
    const platform = await seedPlatformAdmin();
    const manual = await seedAgency();
    await signIn(page, platform.email);
    await openBillingTab(page, manual.orgId);
    await expect(page.getByTestId("text-billing-mode")).toHaveText("Managed by Travana");
    await expect(page.getByTestId("text-billing-lock")).toContainText("Never locked");
    await expect(page.getByTestId("button-resync-billing")).toBeDisabled();
    await expect(page.getByTestId("button-grant-credit")).toBeDisabled();

    const writesBefore = (await fakeStripe.writes()).length;
    await page.getByTestId("button-switch-to-stripe").click();
    await page.getByTestId("button-confirm-billing-mode").click();
    await expect(page.getByTestId("text-billing-mode")).toHaveText("Pays through Stripe");
    // Switching charges nothing and creates nothing at Stripe: the owner chooses a plan through Checkout later.
    expect((await fakeStripe.writes()).length).toBe(writesBefore);
    const [row] = await queryRows<{ billing_mode: string; status: string }>(`select billing_mode, status from org_billing_account where org_id = $1`, [manual.orgId]);
    expect(row).toMatchObject({ billing_mode: "stripe", status: "none" });
    expect(await auditActions(manual.orgId)).toContain("org.billing.mode.change");

    // A live subscription cannot be dropped back to manual: the button says why and the API answers 409.
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const live = await seedLiveSubscriptionAgency(plan);
    await openBillingTab(page, live.orgId);
    await expect(page.getByTestId("button-switch-to-manual")).toBeDisabled();
    await expect(page.getByTestId("text-manual-blocked")).toContainText("live subscription");
    const refused = await page.request.post(`${ADMIN}/organizations/${live.orgId}/billing/mode`, { data: { mode: "manual" } });
    expect(refused.status()).toBe(409);
    expect(((await refused.json()) as ErrorBody).code).toBe("BILLING_LIVE_SUBSCRIPTION");
    const [still] = await queryRows<{ billing_mode: string }>(`select billing_mode from org_billing_account where org_id = $1`, [live.orgId]);
    expect(still!.billing_mode).toBe("stripe");

    // Once the subscription has ended the switch is allowed, and it clears the lock the ending left behind.
    await moveSubscription(live, plan, "canceled", true);
    const [ended] = await queryRows<{ locked_at: Date | null }>(`select locked_at from org_billing_account where org_id = $1`, [live.orgId]);
    expect(ended!.locked_at).not.toBeNull();
    const allowed = await page.request.post(`${ADMIN}/organizations/${live.orgId}/billing/mode`, { data: { mode: "manual" } });
    expect(allowed.status(), await allowed.text()).toBe(200);
    const [manualNow] = await queryRows<{ billing_mode: string; locked_at: Date | null }>(`select billing_mode, locked_at from org_billing_account where org_id = $1`, [live.orgId]);
    expect(manualNow).toMatchObject({ billing_mode: "manual", locked_at: null });
  });

  test("the plan switch is refused for a Stripe agency with a live subscription, and unchanged for a manual agency", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const other = await seedBillingPlan("Pro", 10000, 10);
    const live = await seedLiveSubscriptionAgency(plan);
    const manual = await seedAgency();
    const platform = await seedPlatformAdmin();
    await signIn(page, platform.email);

    const refused = await page.request.patch(`${ADMIN}/organizations/${live.orgId}/plan`, { data: { plan: other.code } });
    expect(refused.status()).toBe(409);
    const refusal = (await refused.json()) as ErrorBody;
    expect(refusal.code).toBe("BILLING_STRIPE_MANAGED");
    expect(refusal.message).toContain("Stripe");
    const [org] = await queryRows<{ plan: string }>(`select plan from organization where id = $1`, [live.orgId]);
    expect(org!.plan).toBe(plan.code);

    // The dialog shows the same message instead of failing silently.
    await page.goto(`/platform-admin/organizations/${live.orgId}`);
    await page.getByTestId("button-change-plan").click();
    await page.getByTestId("select-plan").click();
    await page.getByRole("option", { name: other.code }).click();
    await page.getByTestId("button-confirm-change-plan").click();
    await expect(page.getByTestId("dialog-change-plan")).toContainText("pays through Stripe");

    // A manual agency still changes as before.
    const changed = await page.request.patch(`${ADMIN}/organizations/${manual.orgId}/plan`, { data: { plan: other.code } });
    expect(changed.status(), await changed.text()).toBe(200);
    const [manualOrg] = await queryRows<{ plan: string }>(`select plan from organization where id = $1`, [manual.orgId]);
    expect(manualOrg!.plan).toBe(other.code);
  });

  test("only a Super Admin can reach the billing panel API", async ({ page }) => {
    const agency = await seedAgency();
    await signIn(page, agency.adminEmail);
    for (const [method, path] of [
      ["get", `${ADMIN}/organizations/${agency.orgId}/billing`],
      ["post", `${ADMIN}/organizations/${agency.orgId}/billing/mode`],
      ["post", `${ADMIN}/organizations/${agency.orgId}/billing/resync`],
      ["post", `${ADMIN}/organizations/${agency.orgId}/billing/credit`],
    ] as const) {
      const res = method === "get" ? await page.request.get(path) : await page.request.post(path, { data: {} });
      expect(res.status(), `${method} ${path}`).toBe(403);
    }
  });
});
