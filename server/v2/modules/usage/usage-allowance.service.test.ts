import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../plan/plan.service", () => ({ planService: { getOrgPlan: vi.fn() } }));
vi.mock("../platform-admin/platform-admin-credits.repository", () => ({
  platformAdminCreditsRepository: { findOrgCreditConfig: vi.fn() },
}));

import { usageRepository } from "./usage.repository";
import { planService } from "../plan/plan.service";
import { platformAdminCreditsRepository } from "../platform-admin/platform-admin-credits.repository";
import { effectiveWhatsappAllowance, resolveAllowance, resolveIsellDailyLimit, usageAllowanceService } from "./usage-allowance.service";

vi.mock("./usage.repository", () => ({ usageRepository: { getLimits: vi.fn() } }));

const flags = (over: Record<string, boolean>) => vi.mocked(usageRepository.getLimits).mockResolvedValue(over as never);
const plan = (allowances: Record<string, number>) => vi.mocked(planService.getOrgPlan).mockResolvedValue({ allowances } as never);
const override = (monthlySmsCreditLimit: number | null) =>
  vi.mocked(platformAdminCreditsRepository.findOrgCreditConfig).mockResolvedValue({ monthlySmsCreditLimit } as never);

beforeEach(() => {
  vi.resetAllMocks();
});

describe("usageAllowanceService.getTextAllowance", () => {
  it.each([
    [50, { smsMonthly: 500 }, { allowance: 50, source: "agency", override: 50, planAllowance: 500 }],
    [null, { smsMonthly: 500 }, { allowance: 500, source: "plan", override: null, planAllowance: 500 }],
    [null, {}, { allowance: 100, source: "plan", override: null, planAllowance: null }],
    [0, { smsMonthly: 500 }, { allowance: 0, source: "agency", override: 0, planAllowance: 500 }],
  ])("override %s on plan %o", async (own, allowances, expected) => {
    plan(allowances);
    override(own);
    await expect(usageAllowanceService.getTextAllowance("o1")).resolves.toEqual(expected);
  });
});

describe("effective WhatsApp allowance", () => {
  it("is the override, else the plan's figure, else none", () => {
    expect(effectiveWhatsappAllowance(600, { whatsappMonthly: 1000 })).toEqual({ allowance: 600, source: "agency", override: 600, planAllowance: 1000 });
    expect(effectiveWhatsappAllowance(null, { whatsappMonthly: 1000 })).toEqual({ allowance: 1000, source: "plan", override: null, planAllowance: 1000 });
    expect(effectiveWhatsappAllowance(null, {})).toEqual({ allowance: null, source: null, override: null, planAllowance: null });
  });
});

describe("Super Admin unlimited", () => {
  it("wins over the override, the plan, the default and granted credits, for WhatsApp and texts only", () => {
    const figures = { whatsappLimit: 5, smsLimit: 5, smsGranted: 10, whatsappUnlimited: true, smsUnlimited: true };
    const allowances = { whatsappMonthly: 100, smsMonthly: 100, socialMonthly: 7 };
    expect(resolveAllowance("whatsapp", figures, allowances)).toEqual({ allowance: null, source: "unlimited" });
    expect(resolveAllowance("sms", figures, allowances)).toEqual({ allowance: null, source: "unlimited" });
    expect(resolveAllowance("social", figures, allowances)).toEqual({ allowance: 7, source: "plan" });
  });

  it("one switch does not lift the other", () => {
    const figures = { whatsappLimit: null, smsLimit: null, smsGranted: 0, whatsappUnlimited: true };
    expect(resolveAllowance("sms", figures, {})).toEqual({ allowance: 100, source: "plan" });
  });

  it("gives an unlimited agency no text allowance figure", async () => {
    plan({ smsMonthly: 500 });
    override(50);
    flags({ smsUnlimited: true });
    await expect(usageAllowanceService.getTextAllowance("o1")).resolves.toEqual({ allowance: null, source: "unlimited", override: 50, planAllowance: 500 });
  });

  it("is off for an agency with no usage limits row", async () => {
    await expect(usageAllowanceService.getUnlimited("o1")).resolves.toEqual({ isellChecks: false, whatsapp: false, sms: false });
  });
});

describe("iSell daily limit", () => {
  it("is none when unlimited, else the plan's figure, else 500", () => {
    expect(resolveIsellDailyLimit(true, { isellDaily: 10 })).toBeNull();
    expect(resolveIsellDailyLimit(false, { isellDaily: 1000 })).toBe(1000);
    expect(resolveIsellDailyLimit(false, { isellDaily: 0 })).toBe(0);
    expect(resolveIsellDailyLimit(false, {})).toBe(500);
  });

  it("reads the agency's plan and switch", async () => {
    plan({ isellDaily: 50 });
    await expect(usageAllowanceService.getIsellDailyLimit("o1")).resolves.toBe(50);
    flags({ isellChecksUnlimited: true });
    await expect(usageAllowanceService.getIsellDailyLimit("o1")).resolves.toBeNull();
  });
});
