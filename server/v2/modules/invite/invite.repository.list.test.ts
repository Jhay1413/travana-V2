import { describe, it, expect, vi } from "vitest";

const rows: Array<Record<string, unknown>> = [];
const chain = {
  from: vi.fn(() => chain),
  leftJoin: vi.fn(() => chain),
  where: vi.fn(() => Promise.resolve(rows)),
};
vi.mock("../../config/database", () => ({ db: { select: vi.fn(() => chain) } }));

import { inviteRepository } from "./invite.repository";

const base = {
  userId: "u1", email: "a@x.com", orgRole: "agent", invitedAt: null, inviteTokenExpiry: null,
  invitedBy: "admin", branchId: "b1", branchName: "North",
};

describe("inviteRepository.findPendingByOrg", () => {
  it("adds firstName and lastName, keeping every existing field", async () => {
    rows.length = 0;
    rows.push({ ...base, firstName: "Ann", lastName: "Lee" });
    const [item] = await inviteRepository.findPendingByOrg("o1");
    expect(item).toEqual({ ...base, firstName: "Ann", lastName: "Lee", alsoSells: false });
  });

  it("returns null for a blank name (invitees have none until they accept)", async () => {
    rows.length = 0;
    rows.push({ ...base, firstName: "", lastName: "  " }, { ...base, userId: "u2", firstName: null, lastName: null });
    const items = await inviteRepository.findPendingByOrg("o1");
    expect(items.map((i) => [i.firstName, i.lastName])).toEqual([[null, null], [null, null]]);
  });
});

describe("inviteRepository.findPendingByOrg alsoSells", () => {
  it("is true only for a branch manager holding the agent role", async () => {
    rows.length = 0;
    rows.push(
      { ...base, userId: "m1", orgRole: "branch_manager", agentRoleId: "r1" },
      { ...base, userId: "m2", orgRole: "branch_manager", agentRoleId: null },
      { ...base, userId: "a1", orgRole: "agent", agentRoleId: "r2" },
    );
    const items = await inviteRepository.findPendingByOrg("o1");
    expect(items.map((i) => i.alsoSells)).toEqual([true, false, false]);
    expect(items[0]).not.toHaveProperty("agentRoleId");
  });
});
