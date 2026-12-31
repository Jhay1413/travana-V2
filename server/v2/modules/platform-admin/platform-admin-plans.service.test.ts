import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../plan/plan.repository", () => ({
  planRepository: { findAll: vi.fn(), findByCode: vi.fn(), create: vi.fn(), update: vi.fn() },
}));
vi.mock("./platform-admin-audit.repository", () => ({ platformAdminAuditRepository: { create: vi.fn() } }));

import { platformAdminPlansService } from "./platform-admin-plans.service";
import { planRepository } from "../plan/plan.repository";
import { platformAdminAuditRepository } from "./platform-admin-audit.repository";

const ACTOR = { userId: "pa1", ipAddress: "1.2.3.4", userAgent: "ua", impersonating: false };

function row(over: Record<string, unknown> = {}) {
  return {
    id: "p1", code: "pro", name: "Pro", tagline: null, priceCents: 9900, priceCentsYearly: 99000, currency: "gbp",
    seatLimit: 10, branchLimit: 2, allowances: {}, features: {}, isPublic: true, isActive: true, sortOrder: 0,
    stripeProductId: null, stripePriceMonthlyId: null, stripePriceYearlyId: null,
    createdAt: new Date("2026-12-01T00:00:00Z"), updatedAt: null, ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("platformAdminPlansService.list", () => {
  it("returns every plan as catalogue entries with ISO dates", async () => {
    vi.mocked(planRepository.findAll).mockResolvedValue([row(), row({ code: "old", isActive: false })] as never);
    const out = await platformAdminPlansService.list();
    expect(out.map((p) => p.code)).toEqual(["pro", "old"]);
    expect(out[0]!.createdAt).toBe("2026-12-01T00:00:00.000Z");
    expect(out[0]!.updatedAt).toBeNull();
  });
});

describe("platformAdminPlansService.create", () => {
  it("409s when the code is taken and writes nothing", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row() as never);
    await expect(
      platformAdminPlansService.create({ code: "pro", name: "Pro", priceCents: 100 }, ACTOR),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(planRepository.create).not.toHaveBeenCalled();
    expect(platformAdminAuditRepository.create).not.toHaveBeenCalled();
  });

  it("creates with defaults for the optional fields and audits plan.create", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(null);
    vi.mocked(planRepository.create).mockResolvedValue(row({ code: "team", priceCentsYearly: null }) as never);

    const out = await platformAdminPlansService.create({ code: "team", name: "Team", priceCents: 2000 }, ACTOR);

    expect(vi.mocked(planRepository.create).mock.calls[0]![0]).toMatchObject({
      code: "team", name: "Team", priceCents: 2000, priceCentsYearly: null, seatLimit: null, branchLimit: null,
      allowances: {}, isPublic: true, sortOrder: 0, tagline: null,
    });
    expect(out.code).toBe("team");
    expect(vi.mocked(platformAdminAuditRepository.create).mock.calls[0]![0]).toMatchObject({
      actorUserId: "pa1", action: "plan.create", targetOrgId: null, ipAddress: "1.2.3.4",
    });
  });

  it("still returns the plan when the audit write fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(planRepository.findByCode).mockResolvedValue(null);
    vi.mocked(planRepository.create).mockResolvedValue(row() as never);
    vi.mocked(platformAdminAuditRepository.create).mockRejectedValue(new Error("db down"));
    await expect(platformAdminPlansService.create({ code: "pro", name: "Pro", priceCents: 1 }, ACTOR)).resolves.toMatchObject({ code: "pro" });
  });
});

describe("platformAdminPlansService.update", () => {
  it("404s for an unknown code", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(null);
    await expect(platformAdminPlansService.update("nope", { name: "X" }, ACTOR)).rejects.toMatchObject({ statusCode: 404 });
    expect(planRepository.update).not.toHaveBeenCalled();
  });

  it("patches only the given fields and audits from/to", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row() as never);
    vi.mocked(planRepository.update).mockResolvedValue(row({ priceCents: 12000, updatedAt: new Date("2026-12-02T00:00:00Z") }) as never);

    const out = await platformAdminPlansService.update("pro", { priceCents: 12000 }, ACTOR);

    expect(planRepository.update).toHaveBeenCalledWith("pro", { priceCents: 12000 });
    expect(out.priceCents).toBe(12000);
    const audit = vi.mocked(platformAdminAuditRepository.create).mock.calls[0]![0];
    expect(audit.action).toBe("plan.update");
    expect(audit.metadata).toMatchObject({ code: "pro", from: { priceCents: 9900 }, to: { priceCents: 12000 } });
  });
});

describe("plan switches: features.isellCheck", () => {
  it("create stores the switch the Super Admin chose, empty when none", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(null);
    vi.mocked(planRepository.create).mockResolvedValue(row() as never);
    await platformAdminPlansService.create({ code: "a", name: "A", priceCents: 1, features: { isellCheck: false } }, ACTOR);
    expect(vi.mocked(planRepository.create).mock.calls[0]![0]).toMatchObject({ features: { isellCheck: false } });
    await platformAdminPlansService.create({ code: "b", name: "B", priceCents: 1 }, ACTOR);
    expect(vi.mocked(planRepository.create).mock.calls[1]![0]).toMatchObject({ features: {} });
  });

  it("update merges the switch into what the plan already carries and audits it", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row({ features: { somethingElse: true } }) as never);
    vi.mocked(planRepository.update).mockResolvedValue(row({ features: { somethingElse: true, isellCheck: false } }) as never);
    await platformAdminPlansService.update("pro", { features: { isellCheck: false } }, ACTOR);
    expect(vi.mocked(planRepository.update).mock.calls[0]![1]).toMatchObject({ features: { somethingElse: true, isellCheck: false } });
    expect(vi.mocked(platformAdminAuditRepository.create).mock.calls[0]![0]).toMatchObject({
      metadata: { from: { features: { somethingElse: true } }, to: { features: { somethingElse: true, isellCheck: false } } },
    });
  });

  it("an update without features leaves them alone", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row({ features: { isellCheck: false } }) as never);
    vi.mocked(planRepository.update).mockResolvedValue(row({ features: { isellCheck: false } }) as never);
    await platformAdminPlansService.update("pro", { name: "Pro 2" }, ACTOR);
    expect(vi.mocked(planRepository.update).mock.calls[0]![1]).not.toHaveProperty("features");
  });
});

describe("platformAdminPlansService.archive", () => {
  it("404s for an unknown code", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(null);
    await expect(platformAdminPlansService.archive("nope", ACTOR)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("sets isActive=false and audits plan.archive", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row() as never);
    vi.mocked(planRepository.update).mockResolvedValue(row({ isActive: false }) as never);

    const out = await platformAdminPlansService.archive("pro", ACTOR);

    expect(planRepository.update).toHaveBeenCalledWith("pro", { isActive: false });
    expect(out.isActive).toBe(false);
    expect(vi.mocked(platformAdminAuditRepository.create).mock.calls[0]![0].action).toBe("plan.archive");
  });

  it("is a no-op (no write, no audit) for a plan that is already archived", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row({ isActive: false }) as never);
    const out = await platformAdminPlansService.archive("pro", ACTOR);
    expect(out.isActive).toBe(false);
    expect(planRepository.update).not.toHaveBeenCalled();
    expect(platformAdminAuditRepository.create).not.toHaveBeenCalled();
  });
});

describe("plan update: allowances and prices per extra", () => {
  const stored = {
    allowances: { whatsappMonthly: 1000, smsMonthly: 100, socialMonthly: 60, scrapeMonthly: 200 },
    extraPrices: { whatsappPence: 4, scrapePence: 10 },
  };

  it("keeps the stored keys a save does not send", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row(stored) as never);
    vi.mocked(planRepository.update).mockResolvedValue(row(stored) as never);
    await platformAdminPlansService.update("pro", { allowances: { whatsappMonthly: 2000, smsMonthly: 100 }, extraPrices: { smsPence: 5 } }, ACTOR);
    expect(vi.mocked(planRepository.update).mock.calls[0]![1]).toEqual({
      allowances: { whatsappMonthly: 2000, smsMonthly: 100, socialMonthly: 60, scrapeMonthly: 200 },
      extraPrices: { whatsappPence: 4, scrapePence: 10, smsPence: 5 },
    });
  });

  it("null removes a key, a number sets it, a key not sent is kept", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row(stored) as never);
    vi.mocked(planRepository.update).mockResolvedValue(row(stored) as never);
    await platformAdminPlansService.update(
      "pro",
      { allowances: { whatsappMonthly: null, smsMonthly: 0, socialMonthly: undefined }, extraPrices: { whatsappPence: null, socialPence: 7, smsPence: null } },
      ACTOR,
    );
    const patch = vi.mocked(planRepository.update).mock.calls[0]![1];
    expect(patch).toStrictEqual({
      allowances: { smsMonthly: 0, socialMonthly: 60, scrapeMonthly: 200 },
      extraPrices: { scrapePence: 10, socialPence: 7 },
    });
  });

  it("create stores the allowances and prices and audits them", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(null);
    vi.mocked(planRepository.create).mockResolvedValue(row(stored) as never);
    const out = await platformAdminPlansService.create({ code: "pro", name: "Pro", priceCents: 1, ...stored }, ACTOR);
    expect(vi.mocked(planRepository.create).mock.calls[0]![0]).toMatchObject(stored);
    expect(out).toMatchObject(stored);
    expect(vi.mocked(platformAdminAuditRepository.create).mock.calls[0]![0]).toMatchObject({ metadata: { to: stored } });
  });

  it("an update without them leaves them alone", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(row(stored) as never);
    vi.mocked(planRepository.update).mockResolvedValue(row(stored) as never);
    await platformAdminPlansService.update("pro", { name: "Pro 2" }, ACTOR);
    expect(vi.mocked(planRepository.update).mock.calls[0]![1]).toEqual({ name: "Pro 2" });
  });
});
