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
    expect(item).toEqual({ ...base, firstName: "Ann", lastName: "Lee" });
  });

  it("returns null for a blank name (invitees have none until they accept)", async () => {
    rows.length = 0;
    rows.push({ ...base, firstName: "", lastName: "  " }, { ...base, userId: "u2", firstName: null, lastName: null });
    const items = await inviteRepository.findPendingByOrg("o1");
    expect(items.map((i) => [i.firstName, i.lastName])).toEqual([[null, null], [null, null]]);
  });
});
