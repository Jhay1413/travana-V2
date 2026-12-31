import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./organization.repository", () => ({
  organizationRepository: {
    findAll: vi.fn(),
    findById: vi.fn(),
    findBySlug: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn("ORG_TX")),
    mergeSettingsSection: vi.fn(),
    remove: vi.fn(),
  },
}));

vi.mock("../tour-operator/org-tour-operator.repository", () => ({
  orgTourOperatorRepository: {
    transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn("TX")),
    linkSeedOperators: vi.fn(),
  },
}));
vi.mock("../plan/plan.repository", () => ({ planRepository: { findByCode: vi.fn() } }));

vi.mock("../conversation-integration/sendseven-provisioning.service", () => ({
  sendsevenProvisioningService: { provisionForOrgSafe: vi.fn() },
}));

import { sendsevenProvisioningService } from "../conversation-integration/sendseven-provisioning.service";
import { organizationService } from "./organization.service";
import { organizationRepository } from "./organization.repository";
import { orgTourOperatorRepository } from "../tour-operator/org-tour-operator.repository";
import { planRepository } from "../plan/plan.repository";
import { tourOperatorCommissionSeed } from "@shared/tour-operator-seed";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("organizationService.getById", () => {
  it("throws 404 when the organization does not exist", async () => {
    vi.mocked(organizationRepository.findById).mockResolvedValue(undefined as never);
    await expect(organizationService.getById("o1")).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("organizationService.update", () => {
  it("rejects a slug already used by another organization (409)", async () => {
    vi.mocked(organizationRepository.findBySlug).mockResolvedValue({ id: "other" } as never);

    await expect(organizationService.update("o1", { slug: "taken" })).rejects.toMatchObject({ statusCode: 409 });
    expect(organizationRepository.update).not.toHaveBeenCalled();
  });

  it("allows keeping the org's own slug", async () => {
    vi.mocked(organizationRepository.findBySlug).mockResolvedValue({ id: "o1" } as never);
    vi.mocked(organizationRepository.update).mockResolvedValue({ id: "o1" } as never);

    await expect(organizationService.update("o1", { slug: "mine" })).resolves.toMatchObject({ id: "o1" });
  });

  it("passes settings through as a patch without pre-reading the org", async () => {
    vi.mocked(organizationRepository.update).mockResolvedValue({ id: "o1" } as never);

    await organizationService.update("o1", { name: "N", settings: { currency: "USD" } } as never);

    expect(organizationRepository.findById).not.toHaveBeenCalled();
    expect(vi.mocked(organizationRepository.update).mock.calls[0][1]).toEqual({ name: "N", settings: { currency: "USD" } });
  });

  it("ignores a stale server-owned onboarding key but still merges other keys", async () => {
    vi.mocked(organizationRepository.update).mockResolvedValue({ id: "o1" } as never);

    await organizationService.update("o1", { settings: { onboarding: { status: "pending" }, currency: "USD" } } as never);

    expect(vi.mocked(organizationRepository.update).mock.calls[0][1].settings).toEqual({ currency: "USD" });
  });

  it("strips the server-owned messaging key from the general settings save (only /customer-messaging/settings may change it)", async () => {
    vi.mocked(organizationRepository.update).mockResolvedValue({ id: "o1" } as never);

    await organizationService.update("o1", { settings: { messaging: { autoChannel: "sms" }, currency: "USD" } } as never);

    expect(vi.mocked(organizationRepository.update).mock.calls[0][1].settings).toEqual({ currency: "USD" });
  });

  it("throws 404 when a settings update finds no organization", async () => {
    vi.mocked(organizationRepository.update).mockResolvedValue(null as never);
    await expect(organizationService.update("o1", { settings: { a: 1 } } as never)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("copies the new plan's seat limit onto the organisation", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue({ code: "growth", seatLimit: 25, isActive: true } as never);
    vi.mocked(organizationRepository.update).mockResolvedValue({ id: "o1" } as never);

    await organizationService.update("o1", { plan: "growth" });

    expect(planRepository.findByCode).toHaveBeenCalledWith("growth");
    expect(vi.mocked(organizationRepository.update).mock.calls[0][1]).toMatchObject({ plan: "growth", seatLimit: 25 });
  });

  it("sets seatLimit to null (unlimited) when the plan has no seat cap", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue({ code: "enterprise", seatLimit: null, isActive: true } as never);
    vi.mocked(organizationRepository.update).mockResolvedValue({ id: "o1" } as never);

    await organizationService.update("o1", { plan: "enterprise" });

    expect(vi.mocked(organizationRepository.update).mock.calls[0][1]).toMatchObject({ seatLimit: null });
  });

  it("keeps an explicit seatLimit (platform admin) but still checks the plan exists", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue({ code: "growth", seatLimit: 25, isActive: true } as never);
    vi.mocked(organizationRepository.update).mockResolvedValue({ id: "o1" } as never);

    await organizationService.update("o1", { plan: "growth", seatLimit: 40 });

    expect(planRepository.findByCode).toHaveBeenCalledWith("growth");
    expect(vi.mocked(organizationRepository.update).mock.calls[0][1]).toMatchObject({ seatLimit: 40 });
  });

  it("rejects an unknown plan code with 400 and does not update", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue(null as never);

    await expect(organizationService.update("o1", { plan: "ultra" })).rejects.toMatchObject({ statusCode: 400 });
    expect(organizationRepository.update).not.toHaveBeenCalled();
  });

  it("rejects an archived plan with 422", async () => {
    vi.mocked(planRepository.findByCode).mockResolvedValue({ code: "old", seatLimit: 5, isActive: false } as never);

    await expect(organizationService.update("o1", { plan: "old" })).rejects.toMatchObject({ statusCode: 422 });
    expect(organizationRepository.update).not.toHaveBeenCalled();
  });

  it("throws 404 when the org to update is missing", async () => {
    vi.mocked(organizationRepository.update).mockResolvedValue(undefined as never);
    await expect(organizationService.update("o1", { name: "New" })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("organizationService.create", () => {
  it("links the new org to the seed operators at their seed commission in the same transaction", async () => {
    vi.mocked(organizationRepository.create).mockResolvedValue({ id: "o9" } as never);

    const org = await organizationService.create({ name: "X" } as never);

    expect(org).toEqual({ id: "o9" });
    expect(organizationRepository.create).toHaveBeenCalledWith({ name: "X" }, "TX");
    expect(orgTourOperatorRepository.linkSeedOperators).toHaveBeenCalledWith("o9", tourOperatorCommissionSeed, null, "TX");
  });
});

describe("organizationService.update: logo", () => {
  const url = (orgId: string) => `/api/v2/files/img?key=org-branding%2F${orgId}%2Flogo%2Fa.png`;

  beforeEach(() => {
    vi.mocked(organizationRepository.update).mockResolvedValue({ id: "o1" } as never);
  });

  it("refuses another agency's upload as the logo (400)", async () => {
    for (const logoUrl of [url("o2"), "/api/v2/files/img?key=org-branding%2Fo1%2F..%2Fo2%2Fa.png"]) {
      await expect(organizationService.update("o1", { logoUrl })).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(organizationRepository.update).not.toHaveBeenCalled();
  });

  it("accepts its own upload, an external link (platform admin) and a cleared value", async () => {
    for (const logoUrl of [url("o1"), "https://cdn.example.com/logo.png", null]) {
      await expect(organizationService.update("o1", { logoUrl })).resolves.toBeDefined();
    }
  });
});

describe("organizationService.update: settings sections", () => {
  beforeEach(() => {
    vi.mocked(organizationRepository.update).mockResolvedValue({ id: "o1" } as never);
  });

  it("refuses the sections only the business profile page writes", async () => {
    for (const key of ["profile", "branding", "social", "legal"]) {
      await expect(organizationService.update("o1", { settings: { [key]: {} } } as never), key).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(organizationRepository.update).not.toHaveBeenCalled();
    expect(organizationRepository.mergeSettingsSection).not.toHaveBeenCalled();
  });

  it("merges an object section key by key and only the scalars at the top level, in one transaction", async () => {
    await organizationService.update("o1", { name: "N", settings: { currency: "USD", billing: { vatNumber: "V" } } } as never);

    expect(organizationRepository.transaction).toHaveBeenCalledTimes(1);
    expect(organizationRepository.mergeSettingsSection).toHaveBeenCalledWith("o1", "billing", { vatNumber: "V" }, "ORG_TX");
    expect(organizationRepository.update).toHaveBeenCalledWith("o1", { name: "N", settings: { currency: "USD" } }, "ORG_TX");
  });

  it("leaves settings out of the top-level write when only sections changed", async () => {
    await organizationService.update("o1", { settings: { billing: { city: "Durham" } } } as never);

    expect(organizationRepository.update).toHaveBeenCalledWith("o1", {}, "ORG_TX");
  });
});

describe("organizationService.create messaging workspace", () => {
  it("asks for the workspace once the agency is saved", async () => {
    vi.mocked(organizationRepository.create).mockResolvedValue({ id: "new-org" } as never);
    await organizationService.create({ name: "N" } as never);
    expect(sendsevenProvisioningService.provisionForOrgSafe).toHaveBeenCalledWith("new-org");
  });

  it("asks for nothing when the agency could not be saved", async () => {
    vi.mocked(organizationRepository.create).mockRejectedValueOnce(new Error("duplicate"));
    await expect(organizationService.create({ name: "N" } as never)).rejects.toThrow("duplicate");
    expect(sendsevenProvisioningService.provisionForOrgSafe).not.toHaveBeenCalled();
  });
});
