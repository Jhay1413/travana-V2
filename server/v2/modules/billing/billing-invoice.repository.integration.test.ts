// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import { truncateAll, makeOrg } from "../../test/factories";
import { billingInvoiceRepository as repo, type BillingInvoiceUpsert } from "./billing-invoice.repository";

let orgA: { id: string };
let orgB: { id: string };

const invoice = (orgId: string, stripeInvoiceId: string, issuedAt: string | null, over: Partial<BillingInvoiceUpsert> = {}): BillingInvoiceUpsert => ({
  orgId, stripeInvoiceId, number: `N-${stripeInvoiceId}`, status: "paid", issuedAt: issuedAt ? new Date(issuedAt) : null,
  subtotalCents: 10000, taxCents: 2000, totalCents: 12000, amountPaidCents: 12000, currency: "gbp", attemptCount: 1, ...over,
});

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg({ name: "Agency A" });
  orgB = await makeOrg({ name: "Agency B" });
});

describe("upsert", () => {
  it("inserts, then updates the same Stripe invoice in place (one row, new values)", async () => {
    const first = await repo.upsert(invoice(orgA.id, "in_1", "2026-12-01T00:00:00Z", { status: "open", amountPaidCents: 0, paidAt: null }));
    expect(first).toMatchObject({ status: "open", amountPaidCents: 0, paidAt: null });

    const paidAt = new Date("2026-12-02T10:00:00Z");
    const second = await repo.upsert(invoice(orgA.id, "in_1", "2026-12-01T00:00:00Z", { status: "paid", paidAt, attemptCount: 2 }));
    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ status: "paid", attemptCount: 2 });
    expect(second.paidAt).toEqual(paidAt);
    expect(await repo.listByOrgAndYear(orgA.id, 2026)).toHaveLength(1);
  });

  it("never moves an invoice backwards: a stale 'open' or 'draft' write cannot undo paid or void", async () => {
    const paidAt = new Date("2026-12-02T10:00:00Z");
    await repo.upsert(invoice(orgA.id, "in_paid", "2026-12-01T00:00:00Z", { status: "paid", paidAt }));
    const afterStaleOpen = await repo.upsert(invoice(orgA.id, "in_paid", "2026-12-01T00:00:00Z", { status: "open", paidAt: null, amountPaidCents: 0 }));
    expect(afterStaleOpen).toMatchObject({ status: "paid", amountPaidCents: 12000 });
    expect(afterStaleOpen.paidAt).toEqual(paidAt);
    expect((await repo.upsert(invoice(orgA.id, "in_paid", null, { status: "draft" }))).status).toBe("paid");

    await repo.upsert(invoice(orgA.id, "in_void", "2026-12-01T00:00:00Z", { status: "void" }));
    expect((await repo.upsert(invoice(orgA.id, "in_void", "2026-12-01T00:00:00Z", { status: "open" }))).status).toBe("void");
  });

  it("still moves forward: draft -> open -> uncollectible -> paid", async () => {
    for (const status of ["draft", "open", "uncollectible", "paid"]) {
      expect((await repo.upsert(invoice(orgA.id, "in_fwd", "2026-12-01T00:00:00Z", { status }))).status).toBe(status);
    }
  });

  it("applies the column defaults for amounts and currency", async () => {
    const row = await repo.upsert({ orgId: orgA.id, stripeInvoiceId: "in_min", status: "draft" });
    expect(row).toMatchObject({ subtotalCents: 0, taxCents: 0, totalCents: 0, amountPaidCents: 0, currency: "gbp", attemptCount: 0, issuedAt: null });
  });
});

describe("listByOrgAndYear", () => {
  it("returns only that agency's invoices of that calendar year, newest first, without undated drafts", async () => {
    await repo.upsert(invoice(orgA.id, "in_dec", "2026-12-15T00:00:00Z"));
    await repo.upsert(invoice(orgA.id, "in_jan", "2026-01-01T00:00:00Z"));
    await repo.upsert(invoice(orgA.id, "in_prev", "2025-12-31T23:59:59Z"));
    await repo.upsert(invoice(orgA.id, "in_next", "2027-01-01T00:00:00Z"));
    await repo.upsert(invoice(orgA.id, "in_draft", null, { status: "draft" }));
    await repo.upsert(invoice(orgB.id, "in_other", "2026-06-01T00:00:00Z"));

    const rows = await repo.listByOrgAndYear(orgA.id, 2026);
    expect(rows.map((r) => r.stripeInvoiceId)).toEqual(["in_dec", "in_jan"]);
  });
});

describe("listRecentByOrg", () => {
  it("returns the agency's newest invoices first, limited, never another agency's", async () => {
    await repo.upsert(invoice(orgA.id, "in_r1", "2026-10-01T00:00:00Z"));
    await repo.upsert(invoice(orgA.id, "in_r2", "2026-12-01T00:00:00Z"));
    await repo.upsert(invoice(orgA.id, "in_r3", "2026-11-01T00:00:00Z"));
    await repo.upsert(invoice(orgA.id, "in_r4", null, { status: "draft" }));
    await repo.upsert(invoice(orgB.id, "in_r5", "2026-12-15T00:00:00Z"));
    const rows = await repo.listRecentByOrg(orgA.id, 3);
    expect(rows.map((r) => r.stripeInvoiceId)).toEqual(["in_r2", "in_r3", "in_r1"]);
    expect((await repo.listRecentByOrg(orgA.id, 10)).map((r) => r.stripeInvoiceId)).toEqual(["in_r2", "in_r3", "in_r1", "in_r4"]);
  });
});

describe("summarizeYear", () => {
  it("sums only PAID invoices issued in that year and counts open / uncollectible ones, ignoring drafts, void and other agencies", async () => {
    await repo.upsert(invoice(orgA.id, "in_p1", "2026-01-05T00:00:00Z", { totalCents: 12000 }));
    await repo.upsert(invoice(orgA.id, "in_p2", "2026-06-05T00:00:00Z", { totalCents: 6000 }));
    await repo.upsert(invoice(orgA.id, "in_open", "2026-07-05T00:00:00Z", { status: "open", totalCents: 5000 }));
    await repo.upsert(invoice(orgA.id, "in_unc", "2026-08-05T00:00:00Z", { status: "uncollectible", totalCents: 5000 }));
    await repo.upsert(invoice(orgA.id, "in_void", "2026-09-05T00:00:00Z", { status: "void", totalCents: 9000 }));
    await repo.upsert(invoice(orgA.id, "in_draft", null, { status: "draft", totalCents: 9000 }));
    await repo.upsert(invoice(orgA.id, "in_2025", "2025-12-31T23:59:59Z", { totalCents: 7000 }));
    await repo.upsert(invoice(orgB.id, "in_other", "2026-06-01T00:00:00Z", { totalCents: 99000 }));

    expect(await repo.summarizeYear(orgA.id, 2026)).toEqual({ paidCents: 18000, paidCount: 2, unpaidCount: 2 });
    expect(await repo.summarizeYear(orgA.id, 2025)).toEqual({ paidCents: 7000, paidCount: 1, unpaidCount: 0 });
  });

  it("is all zeros for an agency without invoices", async () => {
    expect(await repo.summarizeYear(orgA.id, 2026)).toEqual({ paidCents: 0, paidCount: 0, unpaidCount: 0 });
  });
});

describe("listIssuedYears", () => {
  it("lists the agency's years with an issued invoice, newest first, once each", async () => {
    await repo.upsert(invoice(orgA.id, "in_a", "2026-01-05T00:00:00Z"));
    await repo.upsert(invoice(orgA.id, "in_b", "2026-02-05T00:00:00Z"));
    await repo.upsert(invoice(orgA.id, "in_c", "2025-12-31T23:59:59Z"));
    await repo.upsert(invoice(orgA.id, "in_draft", null, { status: "draft" }));
    await repo.upsert(invoice(orgB.id, "in_other", "2024-06-01T00:00:00Z"));
    expect(await repo.listIssuedYears(orgA.id)).toEqual([2026, 2025]);
    expect(await repo.listIssuedYears("00000000-0000-0000-0000-000000000000")).toEqual([]);
  });
});

describe("ownership lookups", () => {
  it("findByOrgAndId only matches the agency's own row (another agency's id is a miss)", async () => {
    const mine = await repo.upsert(invoice(orgA.id, "in_mine", "2026-12-01T00:00:00Z"));
    const theirs = await repo.upsert(invoice(orgB.id, "in_theirs", "2026-12-01T00:00:00Z"));
    expect((await repo.findByOrgAndId(orgA.id, mine.id))!.stripeInvoiceId).toBe("in_mine");
    expect(await repo.findByOrgAndId(orgA.id, theirs.id)).toBeNull();
  });

  it("findByStripeInvoiceId finds by the Stripe id", async () => {
    await repo.upsert(invoice(orgA.id, "in_x", "2026-12-01T00:00:00Z"));
    expect((await repo.findByStripeInvoiceId("in_x"))!.orgId).toBe(orgA.id);
    expect(await repo.findByStripeInvoiceId("in_none")).toBeNull();
  });
});
