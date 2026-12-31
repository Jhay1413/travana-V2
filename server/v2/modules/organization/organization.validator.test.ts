import { describe, it, expect } from "vitest";
import {
  assignMemberBranchSchema,
  createOrganizationSchema,
  memberUserIdParams,
  removeMemberSchema,
  teamHistoryQuerySchema,
  setMemberSuspendedSchema,
  unassignMemberBranchSchema,
  updateMemberProfileSchema,
  updateMemberRoleSchema,
  updateOrganizationSchema,
} from "./organization.validator";

describe("createOrganizationSchema", () => {
  it("accepts a valid organization", () => {
    const result = createOrganizationSchema.safeParse({
      body: { name: "Acme", slug: "acme-co", plan: "growth" },
    });
    expect(result.success).toBe(true);
  });

  it("rejects a slug with uppercase or spaces", () => {
    expect(createOrganizationSchema.safeParse({ body: { name: "Acme", slug: "Acme Co" } }).success).toBe(false);
  });

  it("rejects a slug shorter than 3 characters", () => {
    expect(createOrganizationSchema.safeParse({ body: { name: "Acme", slug: "ab" } }).success).toBe(false);
  });

  it("accepts any well-formed plan code (existence is checked by the service) and rejects a malformed one", () => {
    expect(
      createOrganizationSchema.safeParse({ body: { name: "Acme", slug: "acme-co", plan: "ultra" } }).success,
    ).toBe(true);
    expect(
      createOrganizationSchema.safeParse({ body: { name: "Acme", slug: "acme-co", plan: "Ultra Plan" } }).success,
    ).toBe(false);
  });
});

describe("createOrganizationSchema logoUrl", () => {
  const parse = (logoUrl: string) => createOrganizationSchema.safeParse({ body: { name: "Acme", slug: "acme-co", logoUrl } }).success;

  it("refuses a data: URL and accepts a link", () => {
    expect(parse("data:image/png;base64,AAAA")).toBe(false);
    expect(parse("https://cdn.example.com/logo.png")).toBe(true);
  });
});

describe("updateOrganizationSchema", () => {
  it("rejects a brand color that is not a 6-digit hex", () => {
    expect(updateOrganizationSchema.safeParse({ body: { brandColor: "blue" } }).success).toBe(false);
    expect(updateOrganizationSchema.safeParse({ body: { brandColor: "#fff" } }).success).toBe(false);
  });

  it("accepts a valid 6-digit hex brand color", () => {
    expect(updateOrganizationSchema.safeParse({ body: { brandColor: "#1a2b3c" } }).success).toBe(true);
  });

  it("rejects a currency code that is not exactly 3 characters", () => {
    expect(updateOrganizationSchema.safeParse({ body: { settings: { currency: "POUND" } } }).success).toBe(false);
  });

  it("drops seatLimit and isActive: an org admin cannot set them", () => {
    const result = updateOrganizationSchema.safeParse({ body: { name: "Acme", seatLimit: 500, isActive: false } });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.body).toEqual({ name: "Acme" });
    }
  });
});

describe("member validators", () => {
  const uid = "user_abc"; // user ids are text, not uuids
  const branchId = "3f2b8c1e-5d4a-4e6b-9c7d-1a2b3c4d5e6f";

  it("accepts a text user id and rejects an empty one", () => {
    expect(memberUserIdParams.safeParse({ params: { userId: uid } }).success).toBe(true);
    expect(memberUserIdParams.safeParse({ params: { userId: "" } }).success).toBe(false);
  });

  it("updateMemberRoleSchema accepts known roles only", () => {
    expect(updateMemberRoleSchema.safeParse({ params: { userId: uid }, body: { orgRole: "branch_manager" } }).success).toBe(true);
    expect(updateMemberRoleSchema.safeParse({ params: { userId: uid }, body: { orgRole: "wizard" } }).success).toBe(false);
    expect(updateMemberRoleSchema.safeParse({ params: { userId: uid }, body: {} }).success).toBe(false);
  });

  it("setMemberSuspendedSchema requires a boolean, allows notify and is strict", () => {
    const parse = (body: unknown) => setMemberSuspendedSchema.safeParse({ params: { userId: uid }, body });
    expect(parse({ suspended: true, notify: true }).success).toBe(true);
    expect(parse({ suspended: "yes" }).success).toBe(false);
    expect(parse({}).success).toBe(false);
    expect(parse({ suspended: true, extra: 1 }).success).toBe(false);
  });

  it("assign / unassign require uuid branch ids", () => {
    expect(assignMemberBranchSchema.safeParse({ params: { userId: uid }, body: { branchId } }).success).toBe(true);
    expect(assignMemberBranchSchema.safeParse({ params: { userId: uid }, body: { branchId: "nope" } }).success).toBe(false);
    expect(unassignMemberBranchSchema.safeParse({ params: { userId: uid, branchId } }).success).toBe(true);
    expect(unassignMemberBranchSchema.safeParse({ params: { userId: uid, branchId: "x" } }).success).toBe(false);
  });

  describe("updateMemberProfileSchema", () => {
    const parse = (body: unknown) => updateMemberProfileSchema.safeParse({ params: { userId: uid }, body });
    it("needs at least one field", () => {
      expect(parse({}).success).toBe(false);
      expect(parse({ firstName: "Ada" }).success).toBe(true);
    });
    it("trims and bounds names", () => {
      expect(parse({ firstName: "   " }).success).toBe(false);
      expect(parse({ lastName: "x".repeat(61) }).success).toBe(false);
      const ok = parse({ firstName: "  Ada " });
      if (ok.success) expect(ok.data.body.firstName).toBe("Ada");
    });
    it("accepts an empty phone or a plausible one, rejects junk", () => {
      expect(parse({ phoneNumber: "" }).success).toBe(true);
      expect(parse({ phoneNumber: "+44 (0)7700 900123" }).success).toBe(true);
      expect(parse({ phoneNumber: "call me" }).success).toBe(false);
      expect(parse({ phoneNumber: "123" }).success).toBe(false);
    });
  });

  describe("removeMemberSchema", () => {
    const parse = (body: unknown) => removeMemberSchema.safeParse({ params: { userId: uid }, body });
    it("requires the literal REMOVE", () => {
      expect(parse({ confirm: "REMOVE" }).success).toBe(true);
      expect(parse({ confirm: "remove" }).success).toBe(false);
      expect(parse({}).success).toBe(false);
    });
    it("takes a non-empty text new owner id", () => {
      expect(parse({ confirm: "REMOVE", newOwnerId: "user_xyz" }).success).toBe(true);
      expect(parse({ confirm: "REMOVE", newOwnerId: "" }).success).toBe(false);
    });
  });
});

describe("teamHistoryQuerySchema", () => {
  it("accepts a missing limit (the service defaults it)", () => {
    expect(teamHistoryQuerySchema.safeParse({ query: {} }).success).toBe(true);
  });

  it("accepts whole numbers from 1 to 50", () => {
    for (const limit of ["1", "6", "50"]) {
      expect(teamHistoryQuerySchema.safeParse({ query: { limit } }).success).toBe(true);
    }
  });

  it("rejects 0, 51, negatives, decimals, text, blank and repeated values", () => {
    for (const limit of ["0", "51", "-3", "2.5", "abc", "", ["1", "2"], 5]) {
      expect(teamHistoryQuerySchema.safeParse({ query: { limit } }).success).toBe(false);
    }
  });
});

describe("updateOrganizationSchema hardening", () => {
  const parse = (body: Record<string, unknown>) => updateOrganizationSchema.safeParse({ body });

  it("accepts only null or the proxy URL of an uploaded brand image as the logo", () => {
    for (const logoUrl of ["/api/v2/files/img?key=org-branding%2Fo1%2Flogo%2Fa.png", "/api/v2/files/img?key=org-branding/o1/logo/a.png", null]) {
      expect(parse({ logoUrl }).success, String(logoUrl)).toBe(true);
    }
    for (const logoUrl of [
      "https://example.com/logo.png",
      "javascript:alert(1)",
      "data:image/png;base64,iVBORw0KGgo=",
      "/api/v2/files/img?key=client-files/a.pdf",
      "/api/v2/files/img?key=org-branding/o1/../a.png",
      "/api/v2/files/img?key=org-branding/o1/a.png&key=client-files/x",
      "/uploads/a.png",
    ]) {
      expect(parse({ logoUrl }).success, logoUrl).toBe(false);
    }
  });

  it("allows only the settings keys in use: the business profile sections are refused", () => {
    for (const key of ["custom", "profile", "branding", "social", "legal"]) {
      expect(parse({ settings: { [key]: {} } }).success, key).toBe(false);
    }
    expect(
      parse({
        settings: {
          billing: {}, timezone: "Europe/London", currency: "GBP", dateFormat: "dd/MM/yyyy", weekStart: "monday",
          onboarding: { status: "complete" }, messaging: { autoChannel: "sms" },
        },
      }).success,
    ).toBe(true);
  });
});
