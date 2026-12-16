import { describe, expect, it } from "vitest";
import { deriveOrgRoleFromRole, normalizeRole, roleFromOrgRole } from "./use-role";
import { VISIBLE_ROLES, DEFAULT_PERMISSIONS, canAccessModule, ALL_MODULES } from "@/lib/permissions";

describe("deal finder role mapping", () => {
  it("maps the server role and its spellings to DealFinder", () => {
    expect(normalizeRole("deal_finder")).toBe("DealFinder");
    expect(normalizeRole("DealFinder")).toBe("DealFinder");
    expect(normalizeRole("Deal Finder")).toBe("DealFinder");
  });

  it("maps both ways between DealFinder and deal_finder", () => {
    expect(deriveOrgRoleFromRole("DealFinder")).toBe("deal_finder");
    expect(roleFromOrgRole("deal_finder")).toBe("DealFinder");
  });

  it("still falls back to Agent for an unknown role (the old behaviour for everyone else)", () => {
    expect(normalizeRole("something_else")).toBe("Agent");
    expect(normalizeRole(undefined)).toBe("Agent");
    expect(roleFromOrgRole("agent")).toBe("Agent");
  });
});

describe("deal finder permissions", () => {
  it("has an empty matrix, so no agency module is accessible", () => {
    expect(DEFAULT_PERMISSIONS.DealFinder).toEqual({});
    for (const mod of ALL_MODULES) expect(canAccessModule("DealFinder", mod)).toBe(false);
  });

  it("is not a role an agency can pick", () => {
    expect(VISIBLE_ROLES).not.toContain("DealFinder");
  });
});
