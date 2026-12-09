import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./organization-team.repository", () => ({
  organizationTeamRepository: {
    listVisibleMembers: vi.fn(),
    listShopStaff: vi.fn(),
    listRoles: vi.fn(),
    listApprovedLeavesEndingOnOrAfter: vi.fn(),
    findUserNames: vi.fn(),
    findBranchNames: vi.fn(),
  },
}));
vi.mock("./organization-audit.service", () => ({
  organizationAuditService: { listTeamEntries: vi.fn() },
}));

import { organizationTeamService, leaveUntilFor, buildHistoryDetail } from "./organization-team.service";
import { organizationTeamRepository as repo } from "./organization-team.repository";
import { organizationAuditService } from "./organization-audit.service";

// 2026-12-08 12:00 London (GMT in winter)
const NOON = new Date("2026-12-08T12:00:00Z");
const ADMIN = { orgId: "o1", orgRole: "org_admin", branchId: null, branchType: null } as const;
const MANAGER = { orgId: "o1", orgRole: "branch_manager", branchId: "s1", branchType: "shop" } as const;

type Row = {
  branchId: string; branchName: string; userId: string | null; firstName: string | null;
  lastName: string | null; name: string | null; memberRole: string | null;
};
function staff(branchId: string, branchName: string, userId: string, first: string, role = "agent"): Row {
  return { branchId, branchName, userId, firstName: first, lastName: "X", name: `${first} X`, memberRole: role };
}
function emptyShop(branchId: string, branchName: string): Row {
  return { branchId, branchName, userId: null, firstName: null, lastName: null, name: null, memberRole: null };
}
const leave = (userId: string, fromDate: string, toDate: string) => ({ userId, fromDate, toDate });

function setup(opts: { members?: Array<{ userId: string; lastActiveAt: Date | null }>; shops?: Row[]; roles?: Array<{ userId: string; role: string }>; leaves?: Array<{ userId: string; fromDate: string; toDate: string }> } = {}) {
  vi.mocked(repo.listVisibleMembers).mockResolvedValue(opts.members ?? []);
  vi.mocked(repo.listShopStaff).mockResolvedValue(opts.shops ?? []);
  vi.mocked(repo.listRoles).mockResolvedValue(opts.roles ?? []);
  vi.mocked(repo.listApprovedLeavesEndingOnOrAfter).mockResolvedValue(opts.leaves ?? []);
}

beforeEach(() => {
  vi.clearAllMocks();
  setup();
});

describe("leaveUntilFor", () => {
  const today = "2026-12-08";
  it("returns the last day of the leave covering today", () => {
    expect(leaveUntilFor([{ fromDate: "2026-12-07", toDate: "2026-12-10" }], today)).toBe("2026-12-10");
  });
  it("covers a leave that starts or ends today", () => {
    expect(leaveUntilFor([{ fromDate: "2026-12-08", toDate: "2026-12-08" }], today)).toBe("2026-12-08");
  });
  it("ignores leave that ended yesterday or starts tomorrow", () => {
    expect(leaveUntilFor([{ fromDate: "2026-12-01", toDate: "2026-12-07" }], today)).toBeNull();
    expect(leaveUntilFor([{ fromDate: "2026-12-09", toDate: "2026-12-12" }], today)).toBeNull();
  });
  it("extends across directly consecutive leaves, in any input order", () => {
    const spans = [
      { fromDate: "2026-12-14", toDate: "2026-12-18" },
      { fromDate: "2026-12-11", toDate: "2026-12-13" },
      { fromDate: "2026-12-08", toDate: "2026-12-10" },
    ];
    expect(leaveUntilFor(spans, today)).toBe("2026-12-18");
  });
  it("does not bridge a gap of a day or more", () => {
    const spans = [
      { fromDate: "2026-12-08", toDate: "2026-12-10" },
      { fromDate: "2026-12-12", toDate: "2026-12-14" },
    ];
    expect(leaveUntilFor(spans, today)).toBe("2026-12-10");
  });
  it("extends across overlapping leaves and month/year ends", () => {
    const spans = [
      { fromDate: "2026-12-08", toDate: "2026-12-31" },
      { fromDate: "2027-01-01", toDate: "2027-01-03" },
      { fromDate: "2026-12-20", toDate: "2027-01-02" },
    ];
    expect(leaveUntilFor(spans, today)).toBe("2027-01-03");
  });
  it("does not start from a future-only leave even if it chains from nothing", () => {
    expect(leaveUntilFor([{ fromDate: "2026-12-10", toDate: "2026-12-12" }], today)).toBeNull();
  });
});

describe("organizationTeamService.getOverview: today and members", () => {
  it("uses the London date (BST boundary: 23:30 UTC on 1 July is already 2 July)", async () => {
    const res = await organizationTeamService.getOverview(ADMIN, new Date("2026-07-01T23:30:00Z"));
    expect(res.today).toBe("2026-07-02");
    expect(repo.listApprovedLeavesEndingOnOrAfter).toHaveBeenCalledWith("o1", "2026-07-02");
  });

  it("uses GMT in winter (23:30 UTC is still the same London day)", async () => {
    const res = await organizationTeamService.getOverview(ADMIN, new Date("2026-12-08T23:30:00Z"));
    expect(res.today).toBe("2026-12-08");
  });

  it("returns every visible member with ISO lastActiveAt and null for never-seen", async () => {
    setup({
      members: [
        { userId: "u1", lastActiveAt: new Date("2026-12-08T11:59:00Z") },
        { userId: "u2", lastActiveAt: null },
      ],
    });
    const res = await organizationTeamService.getOverview(ADMIN, NOON);
    expect(res.members).toEqual([
      { userId: "u1", lastActiveAt: "2026-12-08T11:59:00.000Z", leaveUntil: null },
      { userId: "u2", lastActiveAt: null, leaveUntil: null },
    ]);
    expect(repo.listVisibleMembers).toHaveBeenCalledWith("o1", null);
  });

  it("sets leaveUntil from approved leave covering today, extended over consecutive leaves", async () => {
    setup({
      members: [{ userId: "u1", lastActiveAt: null }, { userId: "u2", lastActiveAt: null }, { userId: "u3", lastActiveAt: null }, { userId: "u4", lastActiveAt: null }],
      leaves: [
        leave("u1", "2026-12-07", "2026-12-10"),
        leave("u1", "2026-12-11", "2026-12-12"),
        leave("u2", "2026-12-01", "2026-12-07"), // ended yesterday
        leave("u3", "2026-12-09", "2026-12-11"), // starts tomorrow
      ],
    });
    const res = await organizationTeamService.getOverview(ADMIN, NOON);
    expect(res.members.map((m) => [m.userId, m.leaveUntil])).toEqual([
      ["u1", "2026-12-12"], ["u2", null], ["u3", null], ["u4", null],
    ]);
  });

  it("fetches only approved leaves (status filter lives in the repository call; one batched call)", async () => {
    await organizationTeamService.getOverview(ADMIN, NOON);
    expect(repo.listApprovedLeavesEndingOnOrAfter).toHaveBeenCalledTimes(1);
    expect(repo.listShopStaff).toHaveBeenCalledTimes(1);
    expect(repo.listRoles).toHaveBeenCalledTimes(1);
    expect(repo.listVisibleMembers).toHaveBeenCalledTimes(1);
  });
});

describe("organizationTeamService.getOverview: viewer visibility", () => {
  it("fails closed without an organisation", async () => {
    await expect(organizationTeamService.getOverview({ ...ADMIN, orgId: "" }, NOON)).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.listVisibleMembers).not.toHaveBeenCalled();
  });

  it.each(["agent", "homeworker", "social_media_manager", "referral_agent", ""])("refuses %s", async (orgRole) => {
    await expect(organizationTeamService.getOverview({ ...ADMIN, orgRole }, NOON)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("platform admin with an org sees everything", async () => {
    setup({ shops: [emptyShop("s1", "A"), emptyShop("s2", "B")] });
    const res = await organizationTeamService.getOverview({ ...ADMIN, orgRole: "platform_admin" }, NOON);
    expect(res.shops.map((s) => s.branchId)).toEqual(["s1", "s2"]);
    expect(repo.listVisibleMembers).toHaveBeenCalledWith("o1", null);
  });

  it("branch manager gets only their own shop and members limited to that shop", async () => {
    setup({
      members: [{ userId: "u1", lastActiveAt: null }],
      shops: [staff("s1", "North", "u1", "Ann"), staff("s2", "South", "u2", "Bob")],
    });
    const res = await organizationTeamService.getOverview(MANAGER, NOON);
    expect(repo.listVisibleMembers).toHaveBeenCalledWith("o1", "s1");
    expect(res.shops.map((s) => s.branchId)).toEqual(["s1"]);
    expect(res.members.map((m) => m.userId)).toEqual(["u1"]);
  });

  it("branch manager with no shop (or a homeworker branch) sees nothing, and no queries run", async () => {
    for (const viewer of [{ ...MANAGER, branchId: null, branchType: null }, { ...MANAGER, branchType: "homeworker" as const }]) {
      const res = await organizationTeamService.getOverview(viewer, NOON);
      expect(res).toEqual({ today: "2026-12-08", members: [], shops: [] });
    }
    expect(repo.listVisibleMembers).not.toHaveBeenCalled();
  });

  it("a manager's shop still lists other shop names for a person in two shops", async () => {
    setup({ shops: [staff("s1", "North", "u1", "Ann"), staff("s2", "South", "u1", "Ann")] });
    const res = await organizationTeamService.getOverview(MANAGER, NOON);
    expect(res.shops).toHaveLength(1);
    expect(res.shops[0].people[0].otherShops).toEqual(["South"]);
  });
});

describe("organizationTeamService.getOverview: shop cover", () => {
  it("covered when at least one person is not on leave", async () => {
    setup({
      shops: [staff("s1", "North", "u1", "Ann"), staff("s1", "North", "u2", "Bob")],
      leaves: [leave("u1", "2026-12-08", "2026-12-09")],
    });
    const [shop] = (await organizationTeamService.getOverview(ADMIN, NOON)).shops;
    expect(shop.covered).toBe(true);
    expect(shop.people).toEqual([
      { userId: "u1", name: "Ann X", offToday: true, otherShops: [] },
      { userId: "u2", name: "Bob X", offToday: false, otherShops: [] },
    ]);
  });

  it("not covered when everyone is on approved leave", async () => {
    setup({
      shops: [staff("s1", "North", "u1", "Ann"), staff("s1", "North", "u2", "Bob")],
      leaves: [leave("u1", "2026-12-08", "2026-12-09"), leave("u2", "2026-12-01", "2026-12-20")],
    });
    expect((await organizationTeamService.getOverview(ADMIN, NOON)).shops[0].covered).toBe(false);
  });

  it("a leave that is not approved or not today does not make anyone off (repo returns approved only)", async () => {
    setup({
      shops: [staff("s1", "North", "u1", "Ann")],
      leaves: [leave("u1", "2026-12-09", "2026-12-10")],
    });
    const [shop] = (await organizationTeamService.getOverview(ADMIN, NOON)).shops;
    expect(shop.covered).toBe(true);
    expect(shop.people[0].offToday).toBe(false);
  });

  it("a shop with nobody is listed, not covered, with no people", async () => {
    setup({ shops: [emptyShop("s1", "North")] });
    expect((await organizationTeamService.getOverview(ADMIN, NOON)).shops).toEqual([
      { branchId: "s1", name: "North", covered: false, people: [] },
    ]);
  });

  it("a shop whose only member is a social media manager is not covered", async () => {
    setup({
      shops: [staff("s1", "North", "u1", "Sam", "social_media_manager")],
      roles: [{ userId: "u1", role: "social_media_manager" }],
    });
    expect((await organizationTeamService.getOverview(ADMIN, NOON)).shops[0]).toMatchObject({ covered: false, people: [] });
  });

  it("referral-only and homeworker-only people do not count", async () => {
    setup({
      shops: [staff("s1", "North", "u1", "Ref", "referral_agent"), staff("s1", "North", "u2", "Hw", "homeworker")],
      roles: [{ userId: "u1", role: "referral_agent" }, { userId: "u2", role: "homeworker" }],
    });
    expect((await organizationTeamService.getOverview(ADMIN, NOON)).shops[0]).toMatchObject({ covered: false, people: [] });
  });

  it("a person who is an SMM on the membership but also holds agent in the role set counts", async () => {
    setup({
      shops: [staff("s1", "North", "u1", "Sam", "social_media_manager")],
      roles: [{ userId: "u1", role: "social_media_manager" }, { userId: "u1", role: "agent" }],
    });
    expect((await organizationTeamService.getOverview(ADMIN, NOON)).shops[0].covered).toBe(true);
  });

  it("org_admin and branch_manager memberships count", async () => {
    setup({
      shops: [staff("s1", "North", "u1", "Ann", "org_admin"), staff("s2", "South", "u2", "Bob", "branch_manager")],
    });
    const { shops } = await organizationTeamService.getOverview(ADMIN, NOON);
    expect(shops.map((s) => s.covered)).toEqual([true, true]);
  });

  it("a person in two shops counts for both and lists the other shop; off today applies to both", async () => {
    setup({
      shops: [staff("s1", "North", "u1", "Ann"), staff("s2", "South", "u1", "Ann"), staff("s2", "South", "u2", "Bob")],
      leaves: [leave("u1", "2026-12-08", "2026-12-08")],
    });
    const { shops } = await organizationTeamService.getOverview(ADMIN, NOON);
    expect(shops[0]).toMatchObject({ name: "North", covered: false });
    expect(shops[0].people).toEqual([{ userId: "u1", name: "Ann X", offToday: true, otherShops: ["South"] }]);
    expect(shops[1]).toMatchObject({ name: "South", covered: true });
    expect(shops[1].people.find((p) => p.userId === "u1")).toMatchObject({ offToday: true, otherShops: ["North"] });
  });

  it("only people returned by the repository (active, accepted, not suspended/removed) are counted; null person rows are ignored", async () => {
    // A shop whose only membership belongs to a suspended/pending/removed person comes back as a person-less row.
    setup({ shops: [emptyShop("s1", "North"), staff("s2", "South", "u2", "Bob")] });
    const { shops } = await organizationTeamService.getOverview(ADMIN, NOON);
    expect(shops[0]).toMatchObject({ covered: false, people: [] });
    expect(shops[1].covered).toBe(true);
  });

  it("falls back to the account name when first/last are blank, and keeps shop order", async () => {
    setup({
      shops: [
        { branchId: "s1", branchName: "A", userId: "u1", firstName: "", lastName: "", name: "Display Name", memberRole: "agent" },
        emptyShop("s2", "B"),
      ],
    });
    const { shops } = await organizationTeamService.getOverview(ADMIN, NOON);
    expect(shops.map((s) => s.name)).toEqual(["A", "B"]);
    expect(shops[0].people[0].name).toBe("Display Name");
  });
});

describe("buildHistoryDetail", () => {
  const branches = new Map([["b1", "North"]]);

  it("role change", () => {
    expect(buildHistoryDetail("member.role.change", { from: "agent", to: "branch_manager" }, branches)).toEqual({ fromRole: "agent", toRole: "branch_manager" });
    expect(buildHistoryDetail("member.role.change", { from: null, to: "agent" }, branches)).toEqual({ toRole: "agent" });
  });
  it("user.role.add / remove", () => {
    expect(buildHistoryDetail("user.role.add", { role: "agent", primary: "agent" }, branches)).toEqual({ role: "agent" });
    expect(buildHistoryDetail("user.role.remove", { role: "agent", primary: null }, branches)).toEqual({ role: "agent" });
  });
  it("branch assign / unassign resolve the branch name", () => {
    expect(buildHistoryDetail("member.branch.assign", { branchId: "b1", orgRole: "agent" }, branches)).toEqual({ branchName: "North", role: "agent" });
    expect(buildHistoryDetail("member.branch.unassign", { branchId: "b1" }, branches)).toEqual({ branchName: "North" });
  });
  it("an unknown or deleted branch id leaves branchName out", () => {
    expect(buildHistoryDetail("member.branch.unassign", { branchId: "gone" }, branches)).toEqual({});
  });
  it("profile update fields", () => {
    expect(buildHistoryDetail("member.profile.update", { fields: ["firstName", "phoneNumber"] }, branches)).toEqual({ fields: ["firstName", "phoneNumber"] });
  });
  it("suspend / reactivate / remove carry no detail", () => {
    expect(buildHistoryDetail("member.suspend", { notified: true, sessionsDeleted: 2 }, branches)).toEqual({});
    expect(buildHistoryDetail("member.reactivate", {}, branches)).toEqual({});
    expect(buildHistoryDetail("member.remove", { newOwnerId: "u3", moved: {} }, branches)).toEqual({});
  });
  it("invite send / resend / revoke", () => {
    expect(buildHistoryDetail("invite.send", { email: "a@x.com", orgRole: "agent", branchId: "b1" }, branches)).toEqual({ email: "a@x.com", role: "agent", branchName: "North" });
    expect(buildHistoryDetail("invite.resend", { email: "a@x.com" }, branches)).toEqual({ email: "a@x.com" });
    expect(buildHistoryDetail("invite.revoke", { revokedUserId: "u9", email: "a@x.com" }, branches)).toEqual({ email: "a@x.com" });
  });
  it("homeworker share change keeps numbers and nulls, accepts numeric strings", () => {
    expect(buildHistoryDetail("homeworker.share.change", { branchId: "b1", fromSharePercent: null, toSharePercent: 45 }, branches))
      .toEqual({ branchName: "North", fromSharePercent: null, toSharePercent: 45 });
    expect(buildHistoryDetail("homeworker.share.change", { fromSharePercent: "40.00", toSharePercent: "45.50" }, branches))
      .toEqual({ fromSharePercent: 40, toSharePercent: 45.5 });
  });
  it("homeworker archive", () => {
    expect(buildHistoryDetail("homeworker.archive", { branchId: "b1", userId: "hw1" }, branches)).toEqual({ branchName: "North" });
  });
  it("legacy, malformed or unknown metadata degrades to an empty detail and never throws", () => {
    for (const meta of [null, undefined, "x", 42, [], [1, 2], {}, { from: 5, to: {} }, { fields: "nope" }, { branchId: 7 }]) {
      for (const action of ["member.role.change", "member.branch.assign", "member.profile.update", "invite.send", "homeworker.share.change", "something.new"]) {
        expect(() => buildHistoryDetail(action, meta, branches)).not.toThrow();
      }
    }
    expect(buildHistoryDetail("something.new", { any: "thing" }, branches)).toEqual({});
    expect(buildHistoryDetail("member.role.change", { from: 5, to: {} }, branches)).toEqual({});
    expect(buildHistoryDetail("member.profile.update", { fields: "nope" }, branches)).toEqual({});
    expect(buildHistoryDetail("homeworker.share.change", { fromSharePercent: "abc", toSharePercent: {} }, branches)).toEqual({});
  });
});

describe("organizationTeamService.getHistory", () => {
  const row = (over: Record<string, unknown>) => ({
    id: "a1", action: "member.suspend", createdAt: new Date("2026-12-08T09:00:00Z"),
    targetUserId: "u2", metadata: {}, actorName: "Admin One", ...over,
  });

  it("fails closed without an organisation", async () => {
    await expect(organizationTeamService.getHistory("")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("defaults to 6 and clamps to 1..50; fetches via the single multi-prefix call", async () => {
    vi.mocked(organizationAuditService.listTeamEntries).mockResolvedValue([]);
    await organizationTeamService.getHistory("o1");
    await organizationTeamService.getHistory("o1", 500);
    await organizationTeamService.getHistory("o1", 0);
    expect(vi.mocked(organizationAuditService.listTeamEntries).mock.calls.map((c) => c[1])).toEqual([6, 50, 6]);
  });

  it("returns an empty list without any lookups when there are no rows", async () => {
    vi.mocked(organizationAuditService.listTeamEntries).mockResolvedValue([]);
    expect(await organizationTeamService.getHistory("o1")).toEqual({ items: [] });
    expect(repo.findUserNames).not.toHaveBeenCalled();
    expect(repo.findBranchNames).not.toHaveBeenCalled();
  });

  it("maps rows, resolving subject and branch names in two batched lookups", async () => {
    vi.mocked(organizationAuditService.listTeamEntries).mockResolvedValue([
      row({ id: "a1", action: "member.branch.assign", targetUserId: "u2", metadata: { branchId: "b1", orgRole: "agent" } }),
      row({ id: "a2", action: "member.branch.unassign", targetUserId: "u3", metadata: { branchId: "b1" } }),
      row({ id: "a3", action: "member.role.change", targetUserId: "u2", metadata: { from: "agent", to: "branch_manager" } }),
    ] as never);
    vi.mocked(repo.findUserNames).mockResolvedValue([
      { id: "u2", firstName: "Ann", lastName: "Lee", name: "Ann Lee" },
      { id: "u3", firstName: "", lastName: "", name: "Bob Ray" },
    ]);
    vi.mocked(repo.findBranchNames).mockResolvedValue([{ id: "b1", name: "North" }]);

    const { items } = await organizationTeamService.getHistory("o1", 10);

    expect(repo.findUserNames).toHaveBeenCalledTimes(1);
    expect(repo.findUserNames).toHaveBeenCalledWith(expect.arrayContaining(["u2", "u3"]));
    expect(repo.findBranchNames).toHaveBeenCalledTimes(1);
    expect(repo.findBranchNames).toHaveBeenCalledWith("o1", ["b1"]);
    expect(items).toEqual([
      { id: "a1", at: "2026-12-08T09:00:00.000Z", actorName: "Admin One", action: "member.branch.assign", subjectName: "Ann Lee", detail: { branchName: "North", role: "agent" } },
      { id: "a2", at: "2026-12-08T09:00:00.000Z", actorName: "Admin One", action: "member.branch.unassign", subjectName: "Bob Ray", detail: { branchName: "North" } },
      { id: "a3", at: "2026-12-08T09:00:00.000Z", actorName: "Admin One", action: "member.role.change", subjectName: "Ann Lee", detail: { fromRole: "agent", toRole: "branch_manager" } },
    ]);
  });

  it("revoked invite: no user row, so the name/email from metadata is used; null when nothing was recorded", async () => {
    vi.mocked(organizationAuditService.listTeamEntries).mockResolvedValue([
      row({ id: "r1", action: "invite.revoke", targetUserId: null, metadata: { revokedUserId: "u9", email: "x@y.com", firstName: "Xan", lastName: "Yu" } }),
      row({ id: "r2", action: "invite.revoke", targetUserId: null, metadata: { revokedUserId: "u8", email: "z@y.com" } }),
      row({ id: "r3", action: "invite.revoke", targetUserId: null, metadata: { revokedUserId: "u7" } }),
      row({ id: "r4", action: "invite.revoke", targetUserId: null, metadata: null }),
    ] as never);
    vi.mocked(repo.findUserNames).mockResolvedValue([]);
    vi.mocked(repo.findBranchNames).mockResolvedValue([]);
    const { items } = await organizationTeamService.getHistory("o1");
    expect(items.map((i) => i.subjectName)).toEqual(["Xan Yu", "z@y.com", null, null]);
    expect(items[0].detail).toEqual({ email: "x@y.com" });
    expect(items[2].detail).toEqual({});
  });

  it("homeworker rows take the owner from targetUserId or metadata.userId", async () => {
    vi.mocked(organizationAuditService.listTeamEntries).mockResolvedValue([
      row({ id: "h1", action: "homeworker.share.change", targetUserId: null, metadata: { branchId: "b1", userId: "hw1", fromSharePercent: 40, toSharePercent: 50 } }),
      row({ id: "h2", action: "homeworker.archive", targetUserId: "hw1", metadata: { branchId: "b1", userId: "hw1" } }),
    ] as never);
    vi.mocked(repo.findUserNames).mockResolvedValue([{ id: "hw1", firstName: "Hal", lastName: "Wu", name: "Hal Wu" }]);
    vi.mocked(repo.findBranchNames).mockResolvedValue([{ id: "b1", name: "Hal's desk" }]);
    const { items } = await organizationTeamService.getHistory("o1");
    expect(items[0]).toMatchObject({ subjectName: "Hal Wu", detail: { branchName: "Hal's desk", fromSharePercent: 40, toSharePercent: 50 } });
    expect(items[1]).toMatchObject({ subjectName: "Hal Wu", detail: { branchName: "Hal's desk" } });
  });

  it("a deleted subject user and legacy metadata give null subject and empty detail, not an error", async () => {
    vi.mocked(organizationAuditService.listTeamEntries).mockResolvedValue([
      row({ id: "l1", action: "member.role.change", targetUserId: "gone", metadata: "legacy-string" }),
      row({ id: "l2", action: "member.suspend", targetUserId: null, metadata: undefined, actorName: "" }),
    ] as never);
    vi.mocked(repo.findUserNames).mockResolvedValue([]);
    vi.mocked(repo.findBranchNames).mockResolvedValue([]);
    const { items } = await organizationTeamService.getHistory("o1");
    expect(items[0]).toMatchObject({ subjectName: null, detail: {} });
    expect(items[1]).toMatchObject({ subjectName: null, detail: {}, actorName: "" });
  });
});

describe("no-organisation error code", () => {
  it("overview and history 403 with code NO_ORGANISATION and the existing message", async () => {
    await expect(organizationTeamService.getOverview({ ...ADMIN, orgId: "" }, NOON)).rejects.toMatchObject({ statusCode: 403, code: "NO_ORGANISATION", message: "No organisation context" });
    await expect(organizationTeamService.getHistory("")).rejects.toMatchObject({ statusCode: 403, code: "NO_ORGANISATION", message: "No organisation context" });
  });

  it("a role denial keeps no code", async () => {
    await expect(organizationTeamService.getOverview({ ...ADMIN, orgRole: "agent" }, NOON)).rejects.toMatchObject({ statusCode: 403, code: undefined });
  });
});
