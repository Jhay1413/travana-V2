import { describe, expect, it } from "vitest";
import { effectiveSessionUser, isDealFinderUser, routeForSession, sessionHasOrg } from "./deal-finder-access";

const finder = { role: "deal_finder", orgRole: "deal_finder", orgId: null } as const;
const agent = { role: "Agent", orgRole: "agent", orgId: "org-1" } as const;

describe("routeForSession", () => {
  it("sends a loaded deal finder to the shell", () => {
    expect(routeForSession(finder, null)).toBe("deal-finder");
  });

  it("never sends a staff user there", () => {
    expect(routeForSession(agent, null)).toBe("staff");
    expect(routeForSession(agent, finder)).toBe("staff");
    for (const orgRole of ["platform_admin", "org_admin", "branch_manager", "homeworker", "referral_agent", "social_media_manager"] as const) {
      expect(routeForSession({ role: "Agent", orgRole, orgId: "o" }, null)).toBe("staff");
    }
  });

  it("uses the persisted profile while the session is still loading (reload)", () => {
    expect(routeForSession(undefined, finder)).toBe("deal-finder");
    expect(routeForSession(undefined, agent)).toBe("staff");
  });

  it("is staff when nothing is known, or when the session is confirmed gone", () => {
    expect(routeForSession(undefined, null)).toBe("staff");
    expect(routeForSession(null, finder)).toBe("staff");
  });

  it("recognises the role from the plain role field when orgRole is missing", () => {
    expect(isDealFinderUser({ role: "deal_finder", orgRole: null, orgId: null })).toBe(true);
    expect(isDealFinderUser({ role: "Agent", orgRole: null, orgId: "o" })).toBe(false);
  });
});

describe("sessionHasOrg", () => {
  it("is false only for a user known to have no agency", () => {
    expect(sessionHasOrg(finder, null)).toBe(false);
    expect(sessionHasOrg(undefined, finder)).toBe(false);
  });

  it("stays true for staff and while nothing is known", () => {
    expect(sessionHasOrg(agent, null)).toBe(true);
    expect(sessionHasOrg(undefined, agent)).toBe(true);
    expect(sessionHasOrg(undefined, null)).toBe(true);
  });

  it("prefers the loaded session over the stored one", () => {
    expect(effectiveSessionUser(agent, finder)).toBe(agent);
    expect(sessionHasOrg(agent, finder)).toBe(true);
  });
});
