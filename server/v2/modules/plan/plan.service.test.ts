import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./plan.repository", () => ({ planRepository: { findByOrg: vi.fn(), findByCode: vi.fn(), findActivePublic: vi.fn() } }));
vi.mock("../branch/branch.repository", () => ({ branchRepository: { countByOrg: vi.fn() } }));

import { planService } from "./plan.service";
import { toCatalogueEntry, toPublicPlan } from "./plan.mapper";
import { planRepository } from "./plan.repository";
import { branchRepository } from "../branch/branch.repository";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(planRepository.findByOrg).mockResolvedValue({ code: "starter", branchLimit: 2 } as never);
});

describe("planService.assertCanAddBranch", () => {
  it("refuses at the limit with 403 and the BRANCH_LIMIT_REACHED code", async () => {
    vi.mocked(branchRepository.countByOrg).mockResolvedValue(2);
    await expect(planService.assertCanAddBranch("o1")).rejects.toMatchObject({
      statusCode: 403,
      code: "BRANCH_LIMIT_REACHED",
      message: 'Plan "starter" allows 2 branch(es). Upgrade to add more.',
    });
  });

  it("allows below the limit and when unlimited", async () => {
    vi.mocked(branchRepository.countByOrg).mockResolvedValue(1);
    await expect(planService.assertCanAddBranch("o1")).resolves.toBeUndefined();
    vi.mocked(planRepository.findByOrg).mockResolvedValue({ code: "ent", branchLimit: null } as never);
    await expect(planService.assertCanAddBranch("o1")).resolves.toBeUndefined();
  });

  it("counts inside the supplied transaction", async () => {
    vi.mocked(branchRepository.countByOrg).mockResolvedValue(0);
    const tx = { tx: true } as never;
    await planService.assertCanAddBranch("o1", tx);
    expect(branchRepository.countByOrg).toHaveBeenCalledWith("o1", tx);
  });
});

describe("planService.list", () => {
  const plan = (code: string, sortOrder: number, extra: Record<string, unknown> = {}) => ({
    id: code, code, name: code, tagline: null, priceCents: 100, priceCentsYearly: null, currency: "gbp", seatLimit: null,
    branchLimit: null, allowances: {}, features: {}, isPublic: true, isActive: true, sortOrder,
    stripeProductId: "prod_secret", stripePriceMonthlyId: "price_m", stripePriceYearlyId: "price_y",
    createdAt: new Date("2026-12-01T00:00:00Z"), updatedAt: null, ...extra,
  });

  it("returns the active public plans from the repository, without Stripe ids", async () => {
    vi.mocked(planRepository.findActivePublic).mockResolvedValue([plan("starter", 1), plan("growth", 2)] as never);
    const out = await planService.list();
    expect(out.map((p) => p.code)).toEqual(["starter", "growth"]);
    expect(out[0]).not.toHaveProperty("stripeProductId");
    expect(out[0]).not.toHaveProperty("stripePriceMonthlyId");
    expect(planRepository.findByOrg).not.toHaveBeenCalled();
  });

  it("adds the caller's own plan when it is archived or private, in sort order", async () => {
    vi.mocked(planRepository.findActivePublic).mockResolvedValue([plan("starter", 1), plan("growth", 3)] as never);
    vi.mocked(planRepository.findByOrg).mockResolvedValue(plan("legacy", 2, { isActive: false }) as never);
    const out = await planService.list("o1");
    expect(out.map((p) => p.code)).toEqual(["starter", "legacy", "growth"]);
  });

  it("does not duplicate the caller's plan when it is already listed", async () => {
    vi.mocked(planRepository.findActivePublic).mockResolvedValue([plan("starter", 1)] as never);
    vi.mocked(planRepository.findByOrg).mockResolvedValue(plan("starter", 1) as never);
    expect((await planService.list("o1")).map((p) => p.code)).toEqual(["starter"]);
  });
});

describe("plan mapper extraPrices", () => {
  const row = {
    id: "1", code: "starter", name: "Starter", createdAt: new Date("2026-12-01T00:00:00Z"), updatedAt: null,
    allowances: { socialMonthly: 30, scrapeMonthly: 50 }, extraPrices: { whatsappPence: 4, scrapePence: 0 },
  } as never;

  it("carries extraPrices and the new allowances to both shapes", () => {
    for (const out of [toCatalogueEntry(row), toPublicPlan(row)]) {
      expect(out.extraPrices).toEqual({ whatsappPence: 4, scrapePence: 0 });
      expect(out.allowances).toEqual({ socialMonthly: 30, scrapeMonthly: 50 });
    }
  });

  it("defaults extraPrices to an empty object", () => {
    expect(toPublicPlan({ code: "x", createdAt: new Date(), updatedAt: null } as never).extraPrices).toEqual({});
  });
});
