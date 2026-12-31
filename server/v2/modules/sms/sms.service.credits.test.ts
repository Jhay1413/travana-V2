// The text credit ledger records extras against the same allowance the Monthly usage page shows.
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ used: 0, granted: 0, override: null as number | null, charges: 0 }));

vi.mock("../../config/database", () => {
  const query = async (text: string) => {
    if (text.includes('FROM "organization"')) return { rows: [{ sms_overage_price_cents: 5, sms_credits_enabled: true }] };
    if (text.includes("FOR UPDATE")) return { rows: [{ id: "u1", credits_used: db.used, credits_granted: db.granted }] };
    if (text.includes('INSERT INTO "sms_credit_charge"')) {
      db.charges += 1;
      return { rows: [{ id: "ch-1" }] };
    }
    return { rows: [] };
  };
  const select = () => ({
    from: () => ({ where: () => ({ limit: async () => [{ monthlySmsCreditLimit: db.override, smsOveragePriceCents: 5, smsCreditsEnabled: true }] }) }),
  });
  return { db: { select }, pool: { connect: async () => ({ query, release: () => undefined }) } };
});
vi.mock("../plan/plan.service", () => ({ planService: { getOrgPlan: vi.fn(async () => ({ allowances: { smsMonthly: 500 } })) } }));

import { consumeSmsCredit } from "./sms.service";

/** Sends one text when `used` have already gone this month. */
const sendAfter = async (used: number) => {
  db.used = used;
  return (await consumeSmsCredit("org-1")).overage;
};

beforeEach(() => {
  db.used = 0;
  db.granted = 0;
  db.override = null;
  db.charges = 0;
});

describe("consumeSmsCredit", () => {
  it("records no extra for texts 101 to 500 of an agency following a 500-text plan", async () => {
    for (const used of [100, 250, 499]) await expect(sendAfter(used)).resolves.toBe(false);
    expect(db.charges).toBe(0);
    await expect(sendAfter(500)).resolves.toBe(true);
    expect(db.charges).toBe(1);
  });

  it("counts against the agency's override when it has one", async () => {
    db.override = 100;
    await expect(sendAfter(99)).resolves.toBe(false);
    await expect(sendAfter(100)).resolves.toBe(true);
  });

  it("adds the month's granted credits on top", async () => {
    db.granted = 20;
    await expect(sendAfter(519)).resolves.toBe(false);
    await expect(sendAfter(520)).resolves.toBe(true);
  });
});
