// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { organization } from "@shared/schema";
import { truncateAll, makeOrg } from "../../test/factories";
import { billingRepository as repo } from "./billing.repository";

let orgA: { id: string };
let orgB: { id: string };

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg({ name: "Agency A" });
  orgB = await makeOrg({ name: "Agency B" });
});

describe("getOrCreate", () => {
  it("creates a manual, status-none account with the column defaults", async () => {
    const row = await repo.getOrCreate(orgA.id);
    expect(row).toMatchObject({
      orgId: orgA.id, billingMode: "manual", status: "none", country: "GB", cancelAtPeriodEnd: false,
      invoiceEmails: [], stripeCustomerId: null, stripeSubscriptionId: null, lockedAt: null, planCode: null,
    });
  });

  it("is idempotent and safe to call concurrently: still exactly one row per agency", async () => {
    const rows = await Promise.all([repo.getOrCreate(orgA.id), repo.getOrCreate(orgA.id), repo.getOrCreate(orgA.id)]);
    expect(new Set(rows.map((r) => r.id)).size).toBe(1);
    expect((await repo.getOrCreate(orgB.id)).id).not.toBe(rows[0]!.id);
  });
});

describe("update and lookups", () => {
  it("patches fields, stamps updatedAt and leaves other agencies alone", async () => {
    const created = await repo.getOrCreate(orgA.id);
    await repo.getOrCreate(orgB.id);
    const periodEnd = new Date("2027-01-01T00:00:00Z");
    const updated = await repo.update(orgA.id, { billingMode: "stripe", stripeCustomerId: "cus_1", status: "active", planCode: "growth", interval: "month", currentPeriodEnd: periodEnd, invoiceEmails: ["a@x.co", "b@x.co"] });
    expect(updated).toMatchObject({ billingMode: "stripe", stripeCustomerId: "cus_1", status: "active", planCode: "growth", invoiceEmails: ["a@x.co", "b@x.co"] });
    expect(updated!.currentPeriodEnd).toEqual(periodEnd);
    expect(updated!.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());
    expect((await repo.findByOrgId(orgB.id))!.billingMode).toBe("manual");
    expect(await repo.update("00000000-0000-0000-0000-000000000000", { status: "active" })).toBeNull();
  });

  it("finds an account by its Stripe customer id", async () => {
    await repo.getOrCreate(orgA.id);
    await repo.update(orgA.id, { stripeCustomerId: "cus_find" });
    expect((await repo.findByStripeCustomerId("cus_find"))!.orgId).toBe(orgA.id);
    expect(await repo.findByStripeCustomerId("cus_other")).toBeNull();
  });

  it("refuses the same Stripe customer or subscription on two agencies", async () => {
    await repo.getOrCreate(orgA.id);
    await repo.getOrCreate(orgB.id);
    await repo.update(orgA.id, { stripeCustomerId: "cus_dup", stripeSubscriptionId: "sub_dup" });
    await expect(repo.update(orgB.id, { stripeCustomerId: "cus_dup" })).rejects.toThrow();
    await expect(repo.update(orgB.id, { stripeSubscriptionId: "sub_dup" })).rejects.toThrow();
  });

  it("is removed with its organisation", async () => {
    await repo.getOrCreate(orgA.id);
    await db.delete(organization).where(eq(organization.id, orgA.id));
    expect(await repo.findByOrgId(orgA.id)).toBeNull();
  });
});

describe("withOrgLock", () => {
  it("runs the callers for one agency one after the other (no interleaving), and for different agencies in parallel", async () => {
    const log: string[] = [];
    const work = (label: string, orgId: string) =>
      repo.withOrgLock(orgId, async () => {
        log.push(`${label}:start`);
        await new Promise((r) => setTimeout(r, 60));
        log.push(`${label}:end`);
      });
    await Promise.all([work("a1", orgA.id), work("a2", orgA.id)]);
    expect(log).toHaveLength(4);
    expect(log[0]!.endsWith(":start")).toBe(true);
    expect(log[1]).toBe(log[0]!.replace(":start", ":end"));

    log.length = 0;
    await Promise.all([work("a", orgA.id), work("b", orgB.id)]);
    expect(log.slice(0, 2).sort()).toEqual(["a:start", "b:start"]);
  });

  it("writes made inside the lock roll back together when the callback throws", async () => {
    await repo.getOrCreate(orgA.id);
    await expect(
      repo.withOrgLock(orgA.id, async () => {
        await repo.update(orgA.id, { status: "active", planCode: "growth" });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await repo.findByOrgId(orgA.id)).toMatchObject({ status: "none", planCode: null });
  });
});

describe("findLockState", () => {
  it("reads only the lock columns, and null for an agency with no account row", async () => {
    expect(await repo.findLockState(orgA.id)).toBeNull();
    await repo.getOrCreate(orgA.id);
    const lockedAt = new Date("2026-12-01T10:00:00Z");
    const resumes = new Date("2027-01-01T00:00:00Z");
    await repo.update(orgA.id, { billingMode: "stripe", status: "paused", lockedAt, pauseResumesAt: resumes });
    expect(await repo.findLockState(orgA.id)).toEqual({ billingMode: "stripe", status: "paused", lockedAt, pauseResumesAt: resumes });
    expect(await repo.findLockState(orgB.id)).toBeNull();
  });
});

describe("listStripeSubscribedOrgIds", () => {
  it("lists only stripe-mode agencies that have a subscription id", async () => {
    await repo.getOrCreate(orgA.id);
    await repo.getOrCreate(orgB.id);
    await repo.update(orgA.id, { billingMode: "stripe", stripeCustomerId: "cus_l1", stripeSubscriptionId: "sub_l1", status: "active" });
    await repo.update(orgB.id, { billingMode: "manual", stripeCustomerId: "cus_l2", stripeSubscriptionId: "sub_l2", status: "active" });
    expect(await repo.listStripeSubscribedOrgIds()).toEqual([orgA.id]);
    await repo.update(orgA.id, { stripeSubscriptionId: null });
    expect(await repo.listStripeSubscribedOrgIds()).toEqual([]);
  });

  it("keeps ended subscriptions for 30 days only, and always lists the live statuses", async () => {
    const now = new Date("2026-12-18T02:15:00Z");
    await repo.getOrCreate(orgA.id);
    await repo.getOrCreate(orgB.id);
    await repo.update(orgA.id, { billingMode: "stripe", stripeCustomerId: "cus_l3", stripeSubscriptionId: "sub_l3", status: "canceled", canceledAt: new Date("2026-12-01T00:00:00Z") });
    await repo.update(orgB.id, { billingMode: "stripe", stripeCustomerId: "cus_l4", stripeSubscriptionId: "sub_l4", status: "unpaid" });
    expect((await repo.listStripeSubscribedOrgIds(now)).sort()).toEqual([orgA.id, orgB.id].sort());
    await repo.update(orgA.id, { canceledAt: new Date("2026-10-01T00:00:00Z") });
    expect(await repo.listStripeSubscribedOrgIds(now)).toEqual([orgB.id]);
    await repo.update(orgA.id, { canceledAt: null });
    expect(await repo.listStripeSubscribedOrgIds(now)).toEqual([orgB.id]);
  });
});

describe("findOrganizationPlan", () => {
  it("reads what the organisation row says", async () => {
    await repo.applyOrganizationPlan(orgA.id, { plan: "growth", seatLimit: 20 });
    expect(await repo.findOrganizationPlan(orgA.id)).toEqual({ plan: "growth", seatLimit: 20 });
    expect(await repo.findOrganizationPlan("00000000-0000-0000-0000-000000000000")).toBeNull();
  });
});

describe("findOrganizationProfile", () => {
  it("reads name, join date and the old settings blob; null for an unknown agency", async () => {
    await db.update(organization).set({ settings: { billing: { companyName: "Old Co" } } }).where(eq(organization.id, orgA.id));
    const profile = await repo.findOrganizationProfile(orgA.id);
    expect(profile).toMatchObject({ name: "Agency A", settings: { billing: { companyName: "Old Co" } } });
    expect(profile!.createdAt).toBeInstanceOf(Date);
    expect(await repo.findOrganizationProfile("00000000-0000-0000-0000-000000000000")).toBeNull();
  });
});

describe("applyOrganizationPlan", () => {
  it("sets plan and seats and leaves the agency's text override alone", async () => {
    await repo.applyOrganizationPlan(orgA.id, { plan: "growth", seatLimit: 20 });
    let [org] = await db.select().from(organization).where(eq(organization.id, orgA.id));
    expect(org).toMatchObject({ plan: "growth", seatLimit: 20, monthlySmsCreditLimit: null });

    await db.update(organization).set({ monthlySmsCreditLimit: 750 }).where(eq(organization.id, orgA.id));
    await repo.applyOrganizationPlan(orgA.id, { plan: "scale", seatLimit: null });
    [org] = await db.select().from(organization).where(eq(organization.id, orgA.id));
    expect(org).toMatchObject({ plan: "scale", seatLimit: null, monthlySmsCreditLimit: 750 });

    const [other] = await db.select().from(organization).where(eq(organization.id, orgB.id));
    expect(other!.plan).not.toBe("scale");
  });
});
