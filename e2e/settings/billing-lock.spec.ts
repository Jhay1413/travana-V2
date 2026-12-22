import "../helpers/test-db-env";
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { signIn } from "../helpers/deals";
import { seedBillingAccount, seedBillingPlan, seedLiveSubscriptionAgency, type LiveSubscriptionAgency, type SeededBillingPlan } from "../helpers/billing";
import { fakeStripe } from "../helpers/fake-providers";
import { expect, test } from "../helpers/fixtures";
import { queryRows, seedAgency, seedMember } from "../helpers/seed";
import { postSignedStripeEvent } from "../helpers/stripe-webhook";

/**
 * The access lock and the past-due banner (Phase 5). A Stripe-managed agency becomes locked through a signed webhook (its
 * subscription moves to unpaid), exactly as in production; the specs then look at what an agent and the owner can reach.
 * Written, not run here: the suite is run by its owner (WRITTEN, NOT RUN in docs/e2e-test-coverage.md).
 */

const CLIENTS = "/api/v2/clients";
const BILLING = "/api/v2/billing";

interface LockedBody {
  code?: string;
  message?: string;
  billing?: { status: string; owner: boolean; pausedUntil: string | null };
}

/** Moves the agency's fake Stripe subscription to `status` and delivers the signed webhook for it. */
async function moveSubscription(agency: LiveSubscriptionAgency, plan: SeededBillingPlan, status: string): Promise<void> {
  await fakeStripe.putSubscription(agency.subscriptionId, { customer: agency.customerId, priceId: plan.monthlyPriceId, default_payment_method: agency.cardId, status });
  const delivered = await postSignedStripeEvent({
    id: `evt_${randomUUID()}`,
    type: "customer.subscription.updated",
    object: { id: agency.subscriptionId, object: "subscription", customer: agency.customerId },
  });
  expect(delivered.status, JSON.stringify(delivered.body)).toBe(200);
}

async function lockedState(orgId: string): Promise<{ status: string; locked: boolean }> {
  const [row] = await queryRows<{ status: string; locked_at: Date | null }>(`select status, locked_at from org_billing_account where org_id = $1`, [orgId]);
  expect(row, "the agency has a billing account").toBeTruthy();
  return { status: row!.status, locked: row!.locked_at !== null };
}

async function expectLockedApi(page: Page, path: string, owner: boolean): Promise<void> {
  const res = await page.request.get(path);
  expect(res.status(), `${path} while locked`).toBe(403);
  const body = (await res.json()) as LockedBody;
  expect(body.code).toBe("BILLING_LOCKED");
  expect(body.billing?.owner).toBe(owner);
}

test.describe("billing lock", () => {
  test("an unpaid subscription locks the agency: an agent sees the locked screen and the API says BILLING_LOCKED", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    const agent = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent" });

    // Working normally first.
    await signIn(page, agent.email);
    expect((await page.request.get(CLIENTS)).status()).toBe(200);

    await moveSubscription(agency, plan, "unpaid");
    expect(await lockedState(agency.orgId)).toEqual({ status: "unpaid", locked: true });

    await expectLockedApi(page, CLIENTS, false);
    // Billing is no way round it for an agent: refused too (by the lock, which runs before the owner-only check).
    await expectLockedApi(page, `${BILLING}/overview`, false);

    await page.goto("/agent-overview");
    await expect(page.getByTestId("screen-billing-locked")).toBeVisible();
    await expect(page.getByTestId("text-billing-locked-title")).toHaveText("Your account is locked");
    await expect(page.getByTestId("text-billing-locked-reason")).toContainText("unpaid");
    await expect(page.getByTestId("text-billing-locked-next")).toContainText("contact your agency owner");
    await expect(page.getByTestId("text-billing-locked-next")).toContainText("kept");
    // No way to pay for an agent: no Billing button, only "Check again" and "Sign out".
    await expect(page.getByTestId("button-billing-locked-open-billing")).toHaveCount(0);
    await expect(page.getByTestId("button-billing-locked-recheck")).toBeVisible();
    await expect(page.getByTestId("button-billing-locked-sign-out")).toBeVisible();

    // Billing itself is no way round the screen for an agent.
    await page.goto("/agency/billing");
    await expect(page.getByTestId("screen-billing-locked")).toBeVisible();
    await expect(page.getByTestId("page-agency-billing")).toHaveCount(0);
  });

  test("the owner sees why, opens Billing from the locked screen, and can reach nothing else", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    await moveSubscription(agency, plan, "unpaid");

    await signIn(page, agency.adminEmail);
    await page.goto("/agency/overview");
    await expect(page.getByTestId("screen-billing-locked")).toBeVisible();
    await expect(page.getByTestId("text-billing-locked-reason")).toContainText("payment didn’t go through");
    await expect(page.getByTestId("text-billing-locked-next")).toContainText("kept");

    await page.getByTestId("button-billing-locked-open-billing").click();
    await expect(page).toHaveURL(/\/agency\/billing$/);
    await expect(page.getByTestId("page-agency-billing")).toBeVisible();
    await expect(page.getByTestId("banner-billing-locked")).toBeVisible();

    // The API: Billing is open to the owner, everything else is shut.
    expect((await page.request.get(`${BILLING}/overview`)).status()).toBe(200);
    expect((await page.request.get(`${BILLING}/status`)).status()).toBe(200);
    expect((await page.request.get("/api/v2/organizations/me")).status()).toBe(200);
    await expectLockedApi(page, CLIENTS, true);
    await expectLockedApi(page, "/api/v2/dashboard/agent", true);
  });

  test("a paused plan locks the agents and names the restart date to the owner", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    const resumesAt = Math.floor(Date.now() / 1000) + 20 * 24 * 60 * 60;
    await fakeStripe.putSubscription(agency.subscriptionId, {
      customer: agency.customerId, priceId: plan.monthlyPriceId, default_payment_method: agency.cardId, pause_collection: { behavior: "void", resumes_at: resumesAt },
    });
    const delivered = await postSignedStripeEvent({ id: `evt_${randomUUID()}`, type: "customer.subscription.updated", object: { id: agency.subscriptionId, object: "subscription", customer: agency.customerId } });
    expect(delivered.status).toBe(200);
    expect(await lockedState(agency.orgId)).toEqual({ status: "paused", locked: true });

    await signIn(page, agency.adminEmail);
    await page.goto("/agency/overview");
    await expect(page.getByTestId("text-billing-locked-reason")).toContainText("Your plan is paused until");
    await expect(page.getByTestId("button-billing-locked-open-billing")).toHaveText("Open Billing to resume");
  });

  test("paying lifts the lock: the webhook for an active subscription lets everyone back in with nothing lost", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    const agent = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent" });
    const [before] = await queryRows<{ users: string }>(`select count(*)::text as users from "user" where org_id = $1`, [agency.orgId]);

    await moveSubscription(agency, plan, "unpaid");
    await signIn(page, agent.email);
    await expectLockedApi(page, CLIENTS, false);

    await moveSubscription(agency, plan, "active");
    expect(await lockedState(agency.orgId)).toEqual({ status: "active", locked: false });

    // The agent is straight back in: API and screen.
    expect((await page.request.get(CLIENTS)).status()).toBe(200);
    await page.goto("/agent-overview");
    await expect(page.getByTestId("screen-billing-locked")).toHaveCount(0);
    await expect(page.getByTestId("app-content")).toBeVisible();

    // Data was never touched.
    const [after] = await queryRows<{ users: string }>(`select count(*)::text as users from "user" where org_id = $1`, [agency.orgId]);
    expect(after!.users).toBe(before!.users);
  });

  test("while Stripe retries a payment (past due) everyone keeps working and only the owner sees the banner", async ({ page }) => {
    const plan = await seedBillingPlan("Basic", 5000, 5);
    const agency = await seedLiveSubscriptionAgency(plan);
    const agent = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent" });
    await moveSubscription(agency, plan, "past_due");
    expect(await lockedState(agency.orgId)).toEqual({ status: "past_due", locked: false });

    await signIn(page, agent.email);
    expect((await page.request.get(CLIENTS)).status()).toBe(200);
    await page.goto("/agent-overview");
    await expect(page.getByTestId("screen-billing-locked")).toHaveCount(0);
    await expect(page.getByTestId("app-content")).toBeVisible();
    await expect(page.getByTestId("banner-app-past-due")).toHaveCount(0);

    await signIn(page, agency.adminEmail);
    await page.goto("/agency/overview");
    await expect(page.getByTestId("banner-app-past-due")).toBeVisible();
    await expect(page.getByTestId("banner-app-past-due")).toContainText("payment didn’t go through");
    await expect(page.getByTestId("screen-billing-locked")).toHaveCount(0);
    await page.getByTestId("link-app-past-due-billing").click();
    await expect(page).toHaveURL(/\/agency\/billing$/);
    await expect(page.getByTestId("banner-billing-past-due")).toBeVisible();
  });

  test("a manual-mode agency is never locked, even with a stale lock mark on its account", async ({ page }) => {
    const agency = await seedAgency();
    const agent = await seedMember({ orgId: agency.orgId, branchId: agency.branchId, orgRole: "agent" });
    await seedBillingAccount(agency.orgId, { billingMode: "manual", status: "unpaid", lockedAt: new Date() });

    await signIn(page, agent.email);
    expect((await page.request.get(CLIENTS)).status()).toBe(200);
    await page.goto("/agent-overview");
    await expect(page.getByTestId("screen-billing-locked")).toHaveCount(0);
  });

  test("a Stripe agency that never subscribed (choose a plan) is not locked", async ({ page }) => {
    const agency = await seedAgency();
    await seedBillingAccount(agency.orgId, { billingMode: "stripe", status: "none" });
    await signIn(page, agency.adminEmail);
    expect((await page.request.get(CLIENTS)).status()).toBe(200);
    await page.goto("/agency/billing");
    await expect(page.getByTestId("page-agency-billing")).toBeVisible();
    await expect(page.getByTestId("screen-billing-locked")).toHaveCount(0);
  });
});
