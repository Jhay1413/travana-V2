import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../../../services/email-provider", () => ({ getEmailProvider: () => ({ send: vi.fn() }) }));

import { inviteService } from "./invite.service";
import { inviteRepository } from "./invite.repository";
import { listSellers } from "../targets/targets.repository";
import { userOrgRolesRepository } from "../user-org-roles/user-org-roles.repository";
import { truncateAll, makeOrg, makeBranch, makeUser } from "../../test/factories";

// DB-backed: written but only runs when the test database is available.
let org: { id: string };
let branch: { id: string };
let owner: { id: string };

beforeEach(async () => {
  await truncateAll();
  org = await makeOrg();
  branch = await makeBranch(org.id, { name: "Leeds" });
  owner = await makeUser();
});

async function invite(email: string, alsoSells?: boolean): Promise<string> {
  const actor = { orgId: org.id, userId: owner.id, orgRole: "org_admin", branchId: null };
  const result = await inviteService.send({ email, branchId: branch.id, orgRole: "branch_manager", alsoSells }, actor);
  return result.userId;
}

describe("inviting a manager who also sells", () => {
  it("makes them a pending seller, and accepting keeps both roles", async () => {
    const userId = await invite("sells@example.test", true);

    expect((await listSellers(org.id, [branch.id])).map((s) => s.userId)).toEqual([userId]);

    const pending = await inviteRepository.findById(userId);
    await inviteService.acceptInvite({
      token: pending!.inviteToken!,
      firstName: "Mo",
      lastName: "Manager",
      phoneNumber: "07123456789",
      password: "supersecret",
    });

    expect((await userOrgRolesRepository.findRolesByUserAndOrg(userId, org.id)).sort()).toEqual(["agent", "branch_manager"]);
    expect((await inviteRepository.findById(userId))?.orgRole).toBe("branch_manager");
    expect((await listSellers(org.id, [branch.id])).map((s) => s.userId)).toEqual([userId]);
  });

  it("without the tick they are not a seller", async () => {
    await invite("plain@example.test");
    expect(await listSellers(org.id, [branch.id])).toEqual([]);
  });
});
