import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../../config/database", () => ({ db: {}, pool: { connect: async () => ({ query, release: vi.fn() }) } }));

import { platformAdminCreditsRepository } from "./platform-admin-credits.repository";

const answer = (sql: string) => {
  if (sql.includes('FROM "organization"')) return { rows: [{ sms_overage_price_cents: 5, sms_credits_enabled: true }] };
  if (sql.includes("FOR UPDATE")) return { rows: [{ id: "u1", credits_used: 1000, credits_granted: 0 }] };
  if (sql.includes('INSERT INTO "sms_credit_charge"')) return { rows: [{ id: "ch1" }] };
  return { rows: [] };
};
const ran = (needle: string) => query.mock.calls.some(([sql]) => String(sql).includes(needle));

beforeEach(() => {
  query.mockReset();
  query.mockImplementation(async (sql: string) => answer(sql));
});

describe("consumeOneCredit", () => {
  it("charges a text past the allowance", async () => {
    await expect(platformAdminCreditsRepository.consumeOneCredit("o1", "2026-12-01", 100)).resolves.toEqual({ enabled: true, overage: true, chargeId: "ch1" });
    expect(ran('INSERT INTO "sms_credit_charge"')).toBe(true);
  });

  it("unlimited: counts the text and never charges", async () => {
    await expect(platformAdminCreditsRepository.consumeOneCredit("o1", "2026-12-01", null)).resolves.toEqual({ enabled: true, overage: false, chargeId: null });
    expect(ran('UPDATE "sms_credit_usage"')).toBe(true);
    expect(ran('INSERT INTO "sms_credit_charge"')).toBe(false);
  });
});
