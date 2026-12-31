import { describe, expect, it } from "vitest";
import { makeMember } from "./member-fixtures";
import { activeBranches, alsoSells, inviteSellsControl, isHomeworkerMember, isSelf, memberStatus, sellsControl } from "./member-status";
import { buildRows } from "./team-rows";

describe("member-status", () => {
  it("is active with at least one active branch", () => {
    expect(memberStatus(makeMember())).toBe("active");
  });

  it("is suspended when banned or every branch is inactive", () => {
    expect(memberStatus(makeMember({ banned: true }))).toBe("suspended");
    expect(
      memberStatus(makeMember({ branches: [{ branchId: "b1", branchName: "Main", orgRole: "agent", isActive: false }] })),
    ).toBe("suspended");
  });

  it("treats a member without branches as active", () => {
    expect(memberStatus(makeMember({ branches: [] }))).toBe("active");
  });

  it("detects the signed-in user", () => {
    expect(isSelf(makeMember(), "u1")).toBe(true);
    expect(isSelf(makeMember(), "u2")).toBe(false);
    expect(isSelf(makeMember(), undefined)).toBe(false);
  });

  it("detects homeworkers", () => {
    expect(isHomeworkerMember(makeMember({ orgRole: "homeworker" }))).toBe(true);
    expect(isHomeworkerMember(makeMember())).toBe(false);
  });

  it("shows Also sells only for admins and branch managers who hold agent", () => {
    expect(alsoSells(makeMember({ orgRole: "org_admin", roles: ["org_admin", "agent"] }))).toBe(true);
    expect(alsoSells(makeMember({ orgRole: "branch_manager", roles: ["agent"] }))).toBe(true);
    expect(alsoSells(makeMember({ orgRole: "org_admin", roles: ["org_admin"] }))).toBe(false);
    expect(alsoSells(makeMember({ orgRole: "agent", roles: ["agent"] }))).toBe(false);
    expect(alsoSells(makeMember({ orgRole: "org_admin" }))).toBe(false);
  });

  it("lists only active branches", () => {
    const m = makeMember({
      branches: [
        { branchId: "b1", branchName: "A", orgRole: "agent", isActive: true },
        { branchId: "b2", branchName: "B", orgRole: "agent", isActive: false },
      ],
    });
    expect(activeBranches(m).map((b) => b.branchId)).toEqual(["b1"]);
  });
});

describe("sellsControl", () => {
  const owner = { isAdmin: true, suspended: false };

  it.each(["org_admin", "branch_manager"])("is offered for a main role of %s and reflects the agent role", (orgRole) => {
    expect(sellsControl(makeMember({ orgRole, roles: [orgRole] }), owner)).toEqual({ checked: false, lockedReason: null });
    expect(sellsControl(makeMember({ orgRole, roles: [orgRole, "agent"] }), owner)).toEqual({ checked: true, lockedReason: null });
  });

  it.each(["agent", "homeworker", "social_media_manager", "referral_agent"])("is not offered for %s", (orgRole) => {
    expect(sellsControl(makeMember({ orgRole }), owner)).toBeNull();
  });

  it("is locked for a manager and for a suspended person", () => {
    const m = makeMember({ orgRole: "branch_manager", roles: ["agent"] });
    expect(sellsControl(m, { isAdmin: false, suspended: false })).toEqual({ checked: true, lockedReason: "Only the owner can change roles." });
    expect(sellsControl(m, { isAdmin: true, suspended: true })?.lockedReason).toBe("Restore access before changing this.");
  });
});

describe("inviteSellsControl", () => {
  it("is offered for a pending Branch Manager and reflects the invitee's roles", () => {
    expect(inviteSellsControl(["branch_manager"], { isAdmin: true })).toEqual({ checked: false, lockedReason: null });
    expect(inviteSellsControl(["branch_manager", "agent"], { isAdmin: true })).toEqual({ checked: true, lockedReason: null });
    expect(inviteSellsControl(["branch_manager"], { isAdmin: false })?.lockedReason).toBe("Only the owner can change roles.");
  });

  it.each(["agent", "homeworker", "social_media_manager", "org_admin"])("is not offered for a pending %s", (role) => {
    expect(inviteSellsControl([role], { isAdmin: true })).toBeNull();
  });
});

describe("buildRows for a pending manager who also sells", () => {
  const invite = (alsoSells: boolean) =>
    ({
      userId: "i1", email: "m@x.com", orgRole: "branch_manager", invitedAt: null, inviteTokenExpiry: null,
      invitedBy: null, branchId: null, branchName: null, alsoSells,
    });
  const roles = (alsoSells: boolean) =>
    buildRows({ members: [], invites: [invite(alsoSells)], shops: [], overview: undefined, now: new Date() })[0]?.roles;

  it("carries the agent role on their invite row", () => {
    expect(roles(true)).toEqual(["branch_manager", "agent"]);
    expect(roles(false)).toEqual(["branch_manager"]);
  });
});
