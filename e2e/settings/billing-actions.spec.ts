import "../helpers/test-db-env";
import { randomUUID } from "node:crypto";
import { signIn } from "../helpers/deals";
import { seedBillingAccount, seedBillingPlan, seedLiveSubscriptionAgency, seedStripeAgencyWithInvoice } from "../helpers/billing";
import { fakeStripe } from "../helpers/fake-providers";
import { expect, test } from "../helpers/fixtures";
import { queryRows, seedAgency, seedMember, seedPlatformAdmin, unique } from "../helpers/seed";
import { postSignedStripeEvent } from "../helpers/stripe-webhook";

/**
 * The agency Billing page's self-serve actions, against the loopback fake Stripe. Each spec seeds its own plans (unique codes
 * and price ids) and its own agency on a live subscription made through the fake plus a signed webhook, then drives the real
 * screen and reads what the server asked Stripe to do from the fake's recorded calls.
 */

const BILLING = "/api/v2/billing";

interface Body {
  [key: string]: unknown;
}

/** Writes the server made to the fake Stripe whose path contains `part`. */
async function writesTo(part: string) {
  return (await fakeStripe.writes()).filter((c) => c.path.includes(part));
}

async function overviewOf(page: import("@playwright/test").Page): Promise<Body> {
  const res = await page.request.get(`${BILLING}/overview`);
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { data: Body }).data;
}

test.describe("billing page actions", () => {
  test("upgrade shows what it costs, then confirms: Stripe is told to swap the price and the page shows the new plan", async ({ page }) => {
    const basic = await seedBillingPlan("Basic", 5000, 5, 1);
    const pro = await seedBillingPlan("Pro", 10000, 10, 2);
    const agency = await seedLiveSubscriptionAgency(basic);
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/billing");
    await expect(page.getByTestId("text-billing-plan-name")).toHaveText("Travana Basic");

    await page.getByTestId("button-billing-change-plan").click();
    await page.getByTestId(`button-billing-plan-${pro.code}`).click();
    const confirmText = page.getByTestId("text-billing-plan-confirm");
    await expect(confirmText).toContainText("Upgrade to Pro now");
    await expect(confirmText).toContainText("+ VAT today");
    await expect(confirmText).toContainText("£100 + VAT a month");
    // Nothing has changed at Stripe yet: only the preview was asked for.
    expect((await writesTo(`/v1/subscriptions/${agency.subscriptionId}`)).filter((c) => c.method === "POST")).toHaveLength(0);

    await page.getByTestId("button-billing-plan-confirm").click();
    await expect(page.getByTestId("text-billing-message")).toContainText("You’re now on Travana Pro");
    await expect(page.getByTestId("text-billing-plan-name")).toHaveText("Travana Pro");

    const swaps = await writesTo(`/v1/subscriptions/${agency.subscriptionId}`);
    expect(swaps).toHaveLength(1);
    const body = swaps[0]!.body as { items: { price: string }[]; proration_behavior: string };
    expect(body.items[0]!.price).toBe(pro.monthlyPriceId);
    expect(body.proration_behavior).toBe("always_invoice");
    expect(swaps[0]!.idempotencyKey).toContain(`billing:plan-now:${agency.orgId}`);
    const [org] = await queryRows<{ plan: string }>(`select plan from organization where id = $1`, [agency.orgId]);
    expect(org!.plan).toBe(pro.code);

    // A live subscription cannot be checked out again.
    const again = await page.request.post(`${BILLING}/checkout`, { data: { planCode: pro.code, interval: "month" } });
    expect(again.status()).toBe(409);
    expect(((await again.json()) as { code: string }).code).toBe("BILLING_ALREADY_SUBSCRIBED");
  });

  test("a downgrade is blocked while there are more users than the smaller plan allows", async ({ page }) => {
    const tiny = await seedBillingPlan("Tiny", 2000, 2, 1);
    const pro = await seedBillingPlan("Pro", 10000, 10, 2);
    const agency = await seedLiveSubscriptionAgency(pro);
    await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent" });
    await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent" });
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/billing");

    await page.getByTestId("button-billing-change-plan").click();
    await page.getByTestId(`button-billing-plan-${tiny.code}`).click();
    await expect(page.getByTestId("text-billing-plan-confirm")).toContainText("You can’t move to Tiny yet. You have 3 users and Tiny includes 2.");
    await expect(page.getByTestId("button-billing-plan-confirm")).toHaveCount(0);

    const refused = await page.request.post(`${BILLING}/plan`, { data: { planCode: tiny.code, interval: "month" } });
    expect(refused.status()).toBe(409);
    expect(((await refused.json()) as { code: string }).code).toBe("BILLING_PLAN_BLOCKED");
    const schedules = (await writesTo("/v1/subscription_schedules")).filter((c) => (c.body as Body).from_subscription === agency.subscriptionId);
    expect(schedules).toHaveLength(0);
  });

  test("a downgrade is scheduled for renewal and can be canceled", async ({ page }) => {
    const basic = await seedBillingPlan("Basic", 5000, 5, 1);
    const pro = await seedBillingPlan("Pro", 10000, 10, 2);
    const agency = await seedLiveSubscriptionAgency(pro);
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/billing");

    await page.getByTestId("button-billing-change-plan").click();
    await page.getByTestId(`button-billing-plan-${basic.code}`).click();
    await expect(page.getByTestId("text-billing-plan-confirm")).toContainText("Downgrade to Basic from");
    await page.getByTestId("button-billing-plan-confirm").click();

    await expect(page.getByTestId("text-billing-message")).toContainText("Your plan will change to Travana Basic");
    await expect(page.getByTestId("text-billing-plan-note")).toContainText("Changes to Basic");
    await expect(page.getByTestId("text-billing-plan-name")).toHaveText("Travana Pro");
    expect((await writesTo("/v1/subscription_schedules")).length).toBeGreaterThan(0);
    // No immediate swap of the subscription's price.
    const swaps = (await writesTo(`/v1/subscriptions/${agency.subscriptionId}`)).filter((c) => (c.body as Body).items !== undefined);
    expect(swaps).toHaveLength(0);

    await page.getByTestId("button-billing-cancel-pending").click();
    await expect(page.getByTestId("text-billing-message")).toContainText("scheduled plan change was canceled");
    await expect(page.getByTestId("button-billing-cancel-pending")).toHaveCount(0);
    expect((await writesTo("/release")).length).toBeGreaterThan(0); // (the fake is shared; the overview check below is per agency)
    expect((await overviewOf(page)).pendingChange).toBeNull();
  });

  test("a plan that is set to end cannot be changed: the chooser says to undo the cancellation first and the API answers 409 (WRITTEN, NOT RUN)", async ({ page }) => {
    const basic = await seedBillingPlan("Basic", 5000, 5, 1);
    const pro = await seedBillingPlan("Pro", 10000, 10, 2);
    const agency = await seedLiveSubscriptionAgency(basic);
    await signIn(page, agency.adminEmail);
    expect((await page.request.post(`${BILLING}/cancel`)).status()).toBe(200);
    await page.goto("/agency/billing");

    await page.getByTestId("button-billing-change-plan").click();
    await expect(page.getByTestId("text-billing-cancel-pending-block")).toContainText("Undo the cancellation first");
    await expect(page.getByTestId(`button-billing-plan-${pro.code}`)).toBeDisabled();

    for (const path of ["plan/preview", "plan"]) {
      const res = await page.request.post(`${BILLING}/${path}`, { data: { planCode: pro.code, interval: "month" } });
      expect(res.status(), path).toBe(409);
      expect(((await res.json()) as { code: string }).code).toBe("BILLING_CANCEL_PENDING");
    }
    expect((await writesTo(`/v1/subscriptions/${agency.subscriptionId}`)).filter((c) => (c.body as Body).items !== undefined)).toHaveLength(0);

    // Undoing the cancellation opens the chooser again.
    expect((await page.request.post(`${BILLING}/cancel/undo`)).status()).toBe(200);
    await page.reload();
    await page.getByTestId("button-billing-change-plan").click();
    await expect(page.getByTestId("text-billing-cancel-pending-block")).toHaveCount(0);
    await expect(page.getByTestId(`button-billing-plan-${pro.code}`)).toBeEnabled();
  });

  test("billing details are saved, kept after a reload and pushed to Stripe with the VAT number and PO number", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/billing");

    // A bad VAT number never leaves the page.
    await page.getByTestId("input-billing-vat").fill("12345");
    await page.getByTestId("button-billing-save-details").click();
    await expect(page.getByTestId("text-billing-details-error")).toContainText("GB followed by 9 or 12 digits");

    await page.getByTestId("input-billing-company").fill("Tina Travel Ltd");
    await page.getByTestId("input-billing-address-1").fill("2 Low Road");
    await page.getByTestId("input-billing-city").fill("York");
    await page.getByTestId("input-billing-postcode").fill("YO1 1AA");
    await page.getByTestId("input-billing-vat").fill("gb 123 456 789");
    await page.getByTestId("input-billing-email").fill("a@e2e.test, b@e2e.test");
    await page.getByTestId("input-billing-po").fill("PO-77");
    await page.getByTestId("button-billing-save-details").click();
    await expect(page.getByTestId("text-billing-message")).toContainText("Billing details saved");

    await page.reload();
    await expect(page.getByTestId("input-billing-company")).toHaveValue("Tina Travel Ltd");
    await expect(page.getByTestId("input-billing-vat")).toHaveValue("GB123456789");
    await expect(page.getByTestId("input-billing-email")).toHaveValue("a@e2e.test, b@e2e.test");

    const customerWrites = await writesTo(`/v1/customers/${agency.customerId}`);
    const update = customerWrites.find((c) => c.path === `/v1/customers/${agency.customerId}`);
    expect(update, "the customer was updated at Stripe").toBeTruthy();
    const body = update!.body as { name: string; address: { line1: string; postal_code: string }; invoice_settings: { custom_fields: { value: string }[] } };
    expect(body.name).toBe("Tina Travel Ltd");
    expect(body.address).toMatchObject({ line1: "2 Low Road", postal_code: "YO1 1AA" });
    expect(body.invoice_settings.custom_fields[0]!.value).toBe("PO-77");
    const taxId = customerWrites.find((c) => c.path.endsWith("/tax_ids"));
    expect((taxId!.body as Body).value).toBe("GB123456789");
  });

  test("a Travana-managed agency can still save its billing details, and every other change is refused with 409", async ({ page }) => {
    const agency = await seedAgency();
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/billing");

    await page.getByTestId("input-billing-company").fill("Managed Ltd");
    await page.getByTestId("input-billing-address-1").fill("3 Mill Lane");
    await page.getByTestId("input-billing-city").fill("Bath");
    await page.getByTestId("input-billing-postcode").fill("BA1 1AA");
    await page.getByTestId("input-billing-email").fill("accounts@managed.test");
    await page.getByTestId("button-billing-save-details").click();
    await expect(page.getByTestId("text-billing-message")).toContainText("Billing details saved");

    // Stripe controls are off, with the reason on them.
    await expect(page.getByTestId("button-billing-update-card")).toBeDisabled();
    await expect(page.getByTestId("button-billing-apply-promo")).toHaveAttribute("title", /managed by Travana/);
    for (const [method, path, data] of [
      ["post", "/pause", undefined],
      ["post", "/cancel", undefined],
      ["post", "/promo", { code: "X" }],
      ["post", "/checkout", { planCode: "starter", interval: "month" }],
    ] as const) {
      const res = await page.request.fetch(`${BILLING}${path}`, { method, data });
      expect(res.status(), path).toBe(409);
      expect(((await res.json()) as { code: string }).code, path).toBe("BILLING_MANAGED_BY_TRAVANA");
    }
  });

  test("promo codes: a valid one is applied to the subscription, an unknown one is a friendly refusal", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    const code = `E2E${unique("pc").replace(/[^a-z0-9]/gi, "").toUpperCase()}`;
    await fakeStripe.putPromotionCode(`promo_${code}`, code);
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/billing");

    await page.getByTestId("input-billing-promo").fill("nope");
    await page.getByTestId("button-billing-apply-promo").click();
    await expect(page.getByTestId("text-billing-problem")).toContainText("That code isn’t valid");

    await page.getByTestId("input-billing-promo").fill(code.toLowerCase());
    await page.getByTestId("button-billing-apply-promo").click();
    await expect(page.getByTestId("text-billing-message")).toContainText("10% off applied");
    const applied = (await writesTo(`/v1/subscriptions/${agency.subscriptionId}`)).find((c) => (c.body as Body).discounts !== undefined);
    expect((applied!.body as { discounts: { promotion_code: string }[] }).discounts[0]!.promotion_code).toBe(`promo_${code}`);
  });

  test("pause shows the lock warning first, then pauses; resume restarts it; a second pause within 12 months is refused", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/billing");

    await page.getByTestId("button-billing-pause-cancel").click();
    await page.getByTestId("button-billing-pause").click();
    await expect(page.getByTestId("box-billing-pause-confirm")).toContainText("agents can’t sign in");
    await page.getByTestId("button-billing-pause-confirm").click();
    await expect(page.getByTestId("text-billing-message")).toContainText("Plan paused for 1 month");
    await expect(page.getByTestId("text-billing-plan-name")).toContainText("(paused)");
    const pause = (await writesTo(`/v1/subscriptions/${agency.subscriptionId}`)).find((c) => (c.body as Body).pause_collection !== undefined);
    expect((pause!.body as { pause_collection: { behavior: string } }).pause_collection.behavior).toBe("void");

    await page.getByTestId("button-billing-pause-cancel").click();
    await page.getByTestId("button-billing-resume").click();
    await expect(page.getByTestId("text-billing-message")).toContainText("running again");
    await expect(page.getByTestId("text-billing-plan-name")).not.toContainText("(paused)");

    const second = await page.request.post(`${BILLING}/pause`);
    expect(second.status()).toBe(409);
    expect(((await second.json()) as { code: string }).code).toBe("BILLING_PAUSE_LIMIT");
  });

  test("cancel sets the plan to end at the period end, and undo takes it back", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/billing");

    await page.getByTestId("button-billing-pause-cancel").click();
    await expect(page.getByTestId("text-billing-cancel-info")).toContainText("kept for 12 months");
    await page.getByTestId("button-billing-cancel").click();
    await expect(page.getByTestId("text-billing-message")).toContainText("Your plan will end on");
    await expect(page.getByTestId("text-billing-ending")).toBeVisible();
    await expect(page.getByTestId("text-billing-plan-note")).toContainText("Your plan ends on");

    await page.getByTestId("button-billing-cancel-undo").click();
    await expect(page.getByTestId("text-billing-message")).toContainText("carry on as normal");
    await expect(page.getByTestId("text-billing-ending")).toHaveCount(0);

    const flags = (await writesTo(`/v1/subscriptions/${agency.subscriptionId}`)).map((c) => (c.body as Body).cancel_at_period_end).filter((v) => v !== undefined);
    expect(flags).toEqual(["true", "false"]);
  });

  test("payment methods: the saved ones are listed, Make default works, someone else's method is a 404, setup opens a Stripe page", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    const ddId = `pm_${unique("dd")}`;
    await fakeStripe.putPaymentMethod(ddId, agency.customerId, { type: "bacs_debit", bacs_debit: { last4: "1234" } });
    const foreignId = `pm_${unique("foreign")}`;
    await fakeStripe.putPaymentMethod(foreignId, `cus_${unique("other")}`);
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/billing");

    await expect(page.getByTestId("text-billing-method-label")).toHaveText("Visa ending 4242");
    await page.getByTestId(`button-billing-make-default-${ddId}`).click();
    await expect(page.getByTestId("text-billing-message")).toContainText("Bacs Direct Debit ending 1234 is now how you pay.");
    await expect(page.getByTestId("text-billing-method-label")).toHaveText("Bacs Direct Debit ending 1234");
    const set = (await writesTo(`/v1/customers/${agency.customerId}`)).find((c) => (c.body as { invoice_settings?: unknown }).invoice_settings !== undefined);
    expect((set!.body as { invoice_settings: { default_payment_method: string } }).invoice_settings.default_payment_method).toBe(ddId);

    const stolen = await page.request.post(`${BILLING}/payment-methods/${foreignId}/default`);
    expect(stolen.status()).toBe(404);

    const setup = await page.request.post(`${BILLING}/payment-methods/setup`, { data: { type: "bacs_debit" } });
    expect(setup.status(), await setup.text()).toBe(200);
    expect(((await setup.json()) as { data: { url: string } }).data.url).toContain("fake-checkout-");
    const session = (await writesTo("/v1/checkout/sessions")).filter((c) => (c.body as Body).client_reference_id === agency.orgId).pop();
    expect((session!.body as Body).mode).toBe("setup");
  });

  test("checkout for an agency with no subscription returns a Stripe page, and coming back shows the plan once the webhook has landed", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedAgency({ plan: plan.code, seatLimit: plan.seatLimit });
    await seedBillingAccount(agency.orgId, { billingMode: "stripe", status: "none", invoiceEmails: ["accounts@e2e.test"], companyName: "Checkout Ltd" });
    await signIn(page, agency.adminEmail);
    await page.goto("/agency/billing");
    await page.getByTestId("button-billing-change-plan").click();
    await expect(page.getByTestId(`button-billing-plan-${plan.code}`)).toHaveText("Choose");

    const started = await page.request.post(`${BILLING}/checkout`, { data: { planCode: plan.code, interval: "month" } });
    expect(started.status(), await started.text()).toBe(200);
    const url = ((await started.json()) as { data: { url: string } }).data.url;
    expect(url).toContain("fake-checkout-");
    const sessionId = url.split("fake-checkout-")[1]!;

    const session = (await writesTo("/v1/checkout/sessions")).filter((c) => (c.body as Body).client_reference_id === agency.orgId).pop();
    const sent = session!.body as { mode: string; line_items: { price: string }[]; allow_promotion_codes: string; allowed_payment_method_types: string[] };
    expect(sent).toMatchObject({ mode: "subscription", allow_promotion_codes: "true" });
    expect(sent.line_items[0]!.price).toBe(plan.monthlyPriceId);
    expect(sent.allowed_payment_method_types).toEqual(["card", "bacs_debit"]);

    const [row] = await queryRows<{ stripe_customer_id: string | null }>(`select stripe_customer_id from org_billing_account where org_id = $1`, [agency.orgId]);
    expect(row!.stripe_customer_id, "the customer was created and stored").toMatch(/^cus_/);

    // The customer pays on Stripe's page; Stripe tells us.
    await fakeStripe.completeCheckout(sessionId);
    const delivered = await postSignedStripeEvent({
      id: `evt_${randomUUID()}`,
      type: "checkout.session.completed",
      object: { id: sessionId, object: "checkout.session", customer: row!.stripe_customer_id },
    });
    expect(delivered.status, JSON.stringify(delivered.body)).toBe(200);

    await page.goto("/agency/billing?checkout=success");
    await expect(page.getByTestId("text-billing-message")).toContainText("Your plan is active");
    await expect(page.getByTestId("text-billing-plan-name")).toHaveText("Travana Basic");
  });

  test("invoice 'Email to accounts' sends to the invoice addresses; another agency's invoice is a 404", async ({ page }) => {
    const owner = await seedStripeAgencyWithInvoice();
    await signIn(page, owner.adminEmail);
    await page.goto("/agency/billing");
    await page.getByTestId(`button-billing-invoice-view-${owner.invoiceId}`).click();
    await page.getByTestId("button-billing-invoice-email").click();
    await expect(page.getByTestId("text-billing-invoice-emailed")).toContainText("accounts@e2e.test");

    // A Stripe-billed rival (a Travana-managed one is refused earlier, with 409, before any invoice lookup).
    const other = await seedStripeAgencyWithInvoice();
    await signIn(page, other.adminEmail);
    const res = await page.request.post(`${BILLING}/invoices/${owner.invoiceId}/email`);
    expect(res.status()).toBe(404);
  });

  test("a Super Admin signed in as the agency sees disabled controls and every change is refused with 403", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const other = await seedBillingPlan("Pro", 10000, 10);
    const agency = await seedLiveSubscriptionAgency(plan);
    const admin = await seedPlatformAdmin();
    await signIn(page, admin.email);
    const start = await page.request.post(`/api/v2/platform-admin/organizations/${agency.orgId}/impersonate`);
    expect(start.status(), await start.text()).toBeLessThan(300);

    await page.goto("/agency/billing");
    await expect(page.getByTestId("page-agency-billing")).toBeVisible();
    expect((await overviewOf(page)).viewOnly).toBe(true);

    const title = "View only while signed in as this agency";
    for (const id of ["button-billing-update-card", "button-billing-direct-debit", "button-billing-save-details", "button-billing-apply-promo", "button-billing-cycle-year"]) {
      await expect(page.getByTestId(id), id).toBeDisabled();
      await expect(page.getByTestId(id), id).toHaveAttribute("title", title);
    }
    await page.getByTestId("button-billing-change-plan").click();
    await expect(page.getByTestId(`button-billing-plan-${other.code}`)).toBeDisabled();

    for (const [method, path, data] of [
      ["post", "/pause", undefined],
      ["post", "/cancel", undefined],
      ["post", "/plan", { planCode: other.code, interval: "month" }],
      ["post", "/promo", { code: "X" }],
      ["patch", "/details", {}],
      ["delete", "/plan/pending", undefined],
    ] as const) {
      const res = await page.request.fetch(`${BILLING}${path}`, { method, data });
      expect(res.status(), path).toBe(403);
      expect(((await res.json()) as { code: string }).code, path).toBe("BILLING_IMPERSONATION_READ_ONLY");
    }
    expect((await writesTo(`/v1/subscriptions/${agency.subscriptionId}`)).filter((c) => (c.body as Body).items !== undefined)).toHaveLength(0);
  });

  test("agents cannot change anything (403)", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    const agent = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent" });
    await signIn(page, agent.email);
    for (const path of ["/pause", "/cancel", "/resume", "/cancel/undo"]) {
      expect((await page.request.post(`${BILLING}${path}`)).status(), path).toBe(403);
    }
  });
});
