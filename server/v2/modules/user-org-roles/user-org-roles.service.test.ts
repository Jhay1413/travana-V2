import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./user-org-roles.repository", () => ({
  userOrgRolesRepository: {
    findRolesByUserAndOrg: vi.fn(),
    addRole: vi.fn(),
    removeRole: vi.fn(),
    updateUserOrgRole: vi.fn(),
    findUserRole: vi.fn(),
    findUserOrgStanding: vi.fn(),
  },
}));
vi.mock("../branch-member/branch-member.repository", () => ({
  branchMemberRepository: { findActiveContextByUserId: vi.fn() },
}));
vi.mock("../platform-admin/platform-admin-audit.repository", () => ({
  platformAdminAuditRepository: { create: vi.fn() },
}));

import { userOrgRolesService, primaryRole } from "./user-org-roles.service";
import { userOrgRolesRepository } from "./user-org-roles.repository";
import { branchMemberRepository } from "../branch-member/branch-member.repository";

const ACTOR = { userId: "admin1", ipAddress: null, userAgent: null };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("primaryRole — role ranking", () => {
  it("returns the highest-ranked role from the set", () => {
    expect(primaryRole(["agent", "org_admin", "homeworker"])).toBe("org_admin");
    expect(primaryRole(["homeworker", "agent"])).toBe("agent");
  });

  it("returns null for an empty set", () => {
    expect(primaryRole([])).toBeNull();
  });

  it("returns homeworker for a homeworker-only set", () => {
    expect(primaryRole(["homeworker"])).toBe("homeworker");
  });
});

describe("userOrgRolesService.addRole — deal finder", () => {
  it("refuses to give a deal finder any agency role", async () => {
    vi.mocked(userOrgRolesRepository.findUserRole).mockResolvedValueOnce("deal_finder");
    await expect(userOrgRolesService.addRole("df1", "o1", "agent", ACTOR)).rejects.toMatchObject({ statusCode: 400 });
    expect(userOrgRolesRepository.addRole).not.toHaveBeenCalled();
  });
});

describe("userOrgRolesService.addRole — homeworker exclusivity", () => {
  it("rejects homeworker + agent", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["homeworker"] as never);

    await expect(userOrgRolesService.addRole("u1", "o1", "agent", ACTOR)).rejects.toMatchObject({ statusCode: 400 });
    expect(userOrgRolesRepository.addRole).not.toHaveBeenCalled();
  });

  it("rejects agent + homeworker", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["agent"] as never);

    await expect(userOrgRolesService.addRole("u1", "o1", "homeworker", ACTOR)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("rejects homeworker + social_media_manager", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["homeworker"] as never);

    await expect(userOrgRolesService.addRole("u1", "o1", "social_media_manager", ACTOR)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("rejects homeworker + branch_manager and homeworker + org_admin", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["homeworker"] as never);

    await expect(userOrgRolesService.addRole("u1", "o1", "branch_manager", ACTOR)).rejects.toMatchObject({ statusCode: 400 });
    await expect(userOrgRolesService.addRole("u1", "o1", "org_admin", ACTOR)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("rejects adding homeworker even to a user with no roles (created by invite only)", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue([] as never);

    await expect(userOrgRolesService.addRole("u1", "o1", "homeworker", ACTOR)).rejects.toMatchObject({
      statusCode: 400,
      message: "Homeworkers are created by invite; archive and re-invite instead",
    });
    expect(userOrgRolesRepository.addRole).not.toHaveBeenCalled();
  });
});

describe("userOrgRolesService.addRole - membership role bypass", () => {
  it("rejects adding agent to a homeworker who only holds the role via their active membership", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue([] as never);
    vi.mocked(branchMemberRepository.findActiveContextByUserId).mockResolvedValue({ orgId: "o1", orgRole: "homeworker" } as never);

    await expect(userOrgRolesService.addRole("u1", "o1", "agent", ACTOR)).rejects.toMatchObject({ statusCode: 400 });
    expect(userOrgRolesRepository.addRole).not.toHaveBeenCalled();
  });

  it("ignores a membership in another org", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue([] as never);
    vi.mocked(branchMemberRepository.findActiveContextByUserId).mockResolvedValue({ orgId: "other", orgRole: "homeworker" } as never);

    await userOrgRolesService.addRole("u1", "o1", "agent", ACTOR);

    expect(userOrgRolesRepository.addRole).toHaveBeenCalled();
  });
});

describe("userOrgRolesService.removeRole - homeworker", () => {
  it("rejects removing the homeworker role with the invite-only 400", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["homeworker"] as never);

    await expect(userOrgRolesService.removeRole("u1", "o1", "homeworker", ACTOR)).rejects.toMatchObject({
      statusCode: 400,
      message: "Homeworkers are created by invite; archive and re-invite instead",
    });
    expect(userOrgRolesRepository.removeRole).not.toHaveBeenCalled();
  });
});

describe("userOrgRolesService.addRole", () => {
  it("rejects an unknown role", async () => {
    await expect(userOrgRolesService.addRole("u1", "o1", "wizard", ACTOR)).rejects.toMatchObject({ statusCode: 400 });
    expect(userOrgRolesRepository.addRole).not.toHaveBeenCalled();
  });

  it("is a no-op when the user already has the role", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["agent"] as never);

    await userOrgRolesService.addRole("u1", "o1", "agent", ACTOR);

    expect(userOrgRolesRepository.addRole).not.toHaveBeenCalled();
  });

  it("refuses to combine referral_agent with an internal role", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["agent"] as never);

    await expect(userOrgRolesService.addRole("u1", "o1", "referral_agent", ACTOR)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(userOrgRolesRepository.addRole).not.toHaveBeenCalled();
  });

  it("refuses to combine org_admin with branch_manager", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["branch_manager"] as never);

    await expect(userOrgRolesService.addRole("u1", "o1", "org_admin", ACTOR)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(userOrgRolesRepository.addRole).not.toHaveBeenCalled();

    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["org_admin"] as never);

    await expect(userOrgRolesService.addRole("u1", "o1", "branch_manager", ACTOR)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(userOrgRolesRepository.addRole).not.toHaveBeenCalled();
  });

  it("adds a valid role and recomputes the primary", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["agent"] as never);

    await userOrgRolesService.addRole("u1", "o1", "org_admin", ACTOR);

    expect(userOrgRolesRepository.addRole).toHaveBeenCalledOnce();
    expect(userOrgRolesRepository.updateUserOrgRole).toHaveBeenCalledWith("u1", "org_admin");
  });
});

describe("userOrgRolesService.removeRole", () => {
  it("refuses to remove the user's last remaining role", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["agent"] as never);
    vi.mocked(branchMemberRepository.findActiveContextByUserId).mockResolvedValue(null as never);
    vi.mocked(userOrgRolesRepository.findUserRole).mockResolvedValue("agent" as never);

    await expect(userOrgRolesService.removeRole("u1", "o1", "agent", ACTOR)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(userOrgRolesRepository.removeRole).not.toHaveBeenCalled();
  });

  it("removes a role when others remain and recomputes the primary", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["org_admin", "agent"] as never);

    await userOrgRolesService.removeRole("u1", "o1", "agent", ACTOR);

    expect(userOrgRolesRepository.removeRole).toHaveBeenCalledWith("u1", "o1", "agent");
    expect(userOrgRolesRepository.updateUserOrgRole).toHaveBeenCalledWith("u1", "org_admin");
  });

  it("allows removing the last user_org_roles entry when a branch membership role remains", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["agent"] as never);
    vi.mocked(branchMemberRepository.findActiveContextByUserId).mockResolvedValue({ orgId: "o1", orgRole: "branch_manager" } as never);
    vi.mocked(userOrgRolesRepository.findUserRole).mockResolvedValue("agent" as never);

    await userOrgRolesService.removeRole("u1", "o1", "agent", ACTOR);

    expect(userOrgRolesRepository.removeRole).toHaveBeenCalledOnce();
  });
});

describe("userOrgRolesService - a main role with no junction row", () => {
  let junction: string[];

  beforeEach(() => {
    junction = [];
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockImplementation(async () => [...junction]);
    vi.mocked(userOrgRolesRepository.addRole).mockImplementation(async (input) => {
      junction.push(input.role);
    });
    vi.mocked(userOrgRolesRepository.findUserRole).mockResolvedValue("user");
    vi.mocked(branchMemberRepository.findActiveContextByUserId).mockResolvedValue(null as never);
  });

  const standing = (orgRole: string, orgId = "o1") =>
    vi.mocked(userOrgRolesRepository.findUserOrgStanding).mockResolvedValue({ orgId, orgRole });
  const membership = (orgRole: string) =>
    vi.mocked(branchMemberRepository.findActiveContextByUserId).mockResolvedValue({ orgId: "o1", orgRole } as never);
  const written = () => vi.mocked(userOrgRolesRepository.addRole).mock.calls.map(([input]) => input.role);

  it.each(["org_admin", "branch_manager"])("adding agent to a %s writes their row first and leaves them %s", async (main) => {
    standing(main);
    await userOrgRolesService.addRole("u1", "o1", "agent", ACTOR);
    expect(written()).toEqual([main, "agent"]);
    expect(userOrgRolesRepository.updateUserOrgRole).toHaveBeenCalledWith("u1", main);
  });

  it.each(["org_admin", "branch_manager"])("takes a %s main role from the membership when the user row says agent", async (main) => {
    standing("agent");
    membership(main);
    await userOrgRolesService.addRole("u1", "o1", "agent", ACTOR);
    expect(written()).toEqual([main, "agent"]);
    expect(userOrgRolesRepository.updateUserOrgRole).toHaveBeenCalledWith("u1", main);
  });

  it("writes the missing row even when agent is already held", async () => {
    standing("org_admin");
    junction = ["agent"];
    await userOrgRolesService.addRole("u1", "o1", "agent", ACTOR);
    expect(written()).toEqual(["org_admin"]);
    expect(userOrgRolesRepository.updateUserOrgRole).not.toHaveBeenCalled();
  });

  it("platform-admin add path: another role on an owner keeps them an owner", async () => {
    standing("org_admin");
    await userOrgRolesService.addRole("u1", "o1", "social_media_manager", { ...ACTOR, userId: "platform1" });
    expect(written()).toEqual(["org_admin", "social_media_manager"]);
    expect(userOrgRolesRepository.updateUserOrgRole).toHaveBeenCalledWith("u1", "org_admin");
  });

  it("refuses a role that clashes with the main role, writing nothing", async () => {
    standing("org_admin");
    await expect(userOrgRolesService.addRole("u1", "o1", "branch_manager", ACTOR)).rejects.toMatchObject({ statusCode: 400 });
    expect(userOrgRolesRepository.addRole).not.toHaveBeenCalled();
  });

  it("ignores the user row of another organisation", async () => {
    standing("org_admin", "other");
    await userOrgRolesService.addRole("u1", "o1", "agent", ACTOR);
    expect(written()).toEqual(["agent"]);
    expect(userOrgRolesRepository.updateUserOrgRole).toHaveBeenCalledWith("u1", "agent");
  });

  it.each(["org_admin", "branch_manager"])("removing agent from a %s with no row of their own keeps the main role", async (main) => {
    standing(main);
    junction = ["agent"];
    await userOrgRolesService.removeRole("u1", "o1", "agent", ACTOR);
    expect(written()).toEqual([main]);
    expect(userOrgRolesRepository.removeRole).toHaveBeenCalledWith("u1", "o1", "agent");
    expect(userOrgRolesRepository.updateUserOrgRole).toHaveBeenCalledWith("u1", main);
  });

  it("removing the main role itself (platform admin) drops to what is left", async () => {
    standing("org_admin");
    junction = ["org_admin", "agent"];
    await userOrgRolesService.removeRole("u1", "o1", "org_admin", ACTOR);
    expect(written()).toEqual([]);
    expect(userOrgRolesRepository.updateUserOrgRole).toHaveBeenCalledWith("u1", "agent");
  });
});

describe("userOrgRolesService - a pending Branch Manager (no active membership)", () => {
  beforeEach(() => {
    vi.mocked(userOrgRolesRepository.findUserRole).mockResolvedValue("Agent");
    vi.mocked(branchMemberRepository.findActiveContextByUserId).mockResolvedValue(null as never);
    vi.mocked(userOrgRolesRepository.findUserOrgStanding).mockResolvedValue({ orgId: "o1", orgRole: "branch_manager" });
    vi.mocked(userOrgRolesRepository.addRole).mockResolvedValue(undefined);
  });

  it("adds agent without losing the main role", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["branch_manager"] as never);

    await userOrgRolesService.addRole("u1", "o1", "agent", ACTOR);

    expect(vi.mocked(userOrgRolesRepository.addRole).mock.calls.map(([i]) => i.role)).toEqual(["agent"]);
    expect(userOrgRolesRepository.updateUserOrgRole).toHaveBeenLastCalledWith("u1", "branch_manager");
  });

  it("removes only agent and keeps the main role", async () => {
    vi.mocked(userOrgRolesRepository.findRolesByUserAndOrg).mockResolvedValue(["branch_manager", "agent"] as never);

    await userOrgRolesService.removeRole("u1", "o1", "agent", ACTOR);

    expect(userOrgRolesRepository.removeRole).toHaveBeenLastCalledWith("u1", "o1", "agent");
    expect(userOrgRolesRepository.updateUserOrgRole).toHaveBeenLastCalledWith("u1", "branch_manager");
  });
});
