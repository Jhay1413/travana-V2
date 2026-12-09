import { describe, expect, it } from "vitest";
import type { PendingInvite } from "@/features/invite/api/invite.api";
import type { TeamOverview } from "../types";
import { makeMember } from "./member-fixtures";
import {
  buildRows,
  deriveStatus,
  filterChips,
  filterRows,
  initialsOf,
  selectedRow,
  shopFilter,
  shopLabel,
  teamSub,
} from "./team-rows";

const now = new Date("2026-12-08T12:00:00Z");
const shops = [
  { id: "h", name: "Houghton" },
  { id: "d", name: "Durham" },
];
const branch = (id: string, name: string, isActive = true) => ({ branchId: id, branchName: name, orgRole: "agent", isActive });

const overview: TeamOverview = {
  today: "2026-12-08",
  members: [
    { userId: "james", lastActiveAt: "2026-12-08T11:58:00Z", leaveUntil: null },
    { userId: "sam", lastActiveAt: "2026-12-07T09:00:00Z", leaveUntil: "2026-12-09" },
    { userId: "priya", lastActiveAt: null, leaveUntil: null },
    { userId: "gone", lastActiveAt: "2026-12-06T09:00:00Z", leaveUntil: "2026-12-09" },
  ],
  shops: [],
};

const members = [
  makeMember({ id: "james", name: "James Love", email: "j@x.com", orgRole: "org_admin", branches: [] }),
  makeMember({ id: "tina", name: "Tina Hay", email: "t@x.com", orgRole: "branch_manager", branches: [branch("h", "Houghton"), branch("d", "Durham")], roles: ["branch_manager", "agent"] }),
  makeMember({ id: "sam", name: "Sam Patel", email: "s@x.com", branches: [branch("d", "Durham")] }),
  makeMember({ id: "priya", name: "Priya Shah", email: "p@x.com", orgRole: "homeworker", branches: [branch("hw", "Priya home")] }),
  makeMember({ id: "gone", name: "Gone Person", email: "g@x.com", banned: true, branches: [branch("d", "Durham", false)] }),
];
const invites: PendingInvite[] = [
  { userId: "ellie", email: "ellie@x.com", firstName: "Ellie", lastName: "Grant", orgRole: "agent", invitedAt: "2026-12-05T10:00:00Z", inviteTokenExpiry: null, invitedBy: null, branchId: "d", branchName: "Durham" },
  { userId: "anon", email: "anon@x.com", orgRole: "homeworker", invitedAt: null, inviteTokenExpiry: null, invitedBy: null, branchId: null, branchName: null },
];

const rows = buildRows({ members, invites, shops, overview, now });
const byId = (id: string) => rows.find((r) => r.id === id)!;

describe("deriveStatus", () => {
  it("paused beats off, off beats active", () => {
    expect(deriveStatus({ suspended: true, leaveUntil: "2026-12-09" })).toBe("paused");
    expect(deriveStatus({ suspended: false, leaveUntil: "2026-12-09" })).toBe("off");
    expect(deriveStatus({ suspended: false, leaveUntil: null })).toBe("active");
  });
});

describe("buildRows", () => {
  it("lists members then invites", () => {
    expect(rows.map((r) => r.id)).toEqual(["james", "tina", "sam", "priya", "gone", "ellie", "anon"]);
  });

  it("an owner with no shop works from No shop", () => {
    expect(byId("james").worksFrom).toBe("No shop");
    expect(byId("james").seen).toBe("Online now");
  });

  it("a person in several shops lists them all and keeps extra roles", () => {
    expect(byId("tina").worksFrom).toBe("Houghton, Durham");
    expect(byId("tina").shopIds).toEqual(["h", "d"]);
    expect(byId("tina").roles).toEqual(["branch_manager", "agent"]);
  });

  it("marks leave and shows the holiday line", () => {
    expect(byId("sam").status).toBe("off");
    expect(byId("sam").seen).toBe("Holiday until Wed 9 Dec");
  });

  it("homeworkers work from Home and have no shop ids; never seen reads Not seen yet", () => {
    expect(byId("priya").worksFrom).toBe("Home");
    expect(byId("priya").shopIds).toEqual([]);
    expect(byId("priya").homeworker).toBe(true);
    expect(byId("priya").seen).toBe("Not seen yet");
  });

  it("suspended people keep their shops and the activity line, not the leave line", () => {
    expect(byId("gone").status).toBe("paused");
    expect(byId("gone").worksFrom).toBe("Durham");
    expect(byId("gone").seen).toBe("Active 2 days ago");
  });

  it("invites use their name when present, else the email, with the sent date", () => {
    expect(byId("ellie").name).toBe("Ellie Grant");
    expect(byId("ellie").status).toBe("invited");
    expect(byId("ellie").seen).toBe("Invite sent Sat 5 Dec");
    expect(byId("ellie").shopIds).toEqual(["d"]);
    expect(byId("anon").name).toBe("anon@x.com");
    expect(byId("anon").worksFrom).toBe("Home");
    expect(byId("anon").seen).toBe("Invite sent");
  });

  it("shows no seen line for members the overview does not mention, or while it loads", () => {
    const partial = buildRows({ members, invites: [], shops, overview: { ...overview, members: [] }, now });
    expect(partial.every((r) => r.seen === "")).toBe(true);
    const loading = buildRows({ members, invites: [], shops, overview: undefined, now });
    expect(loading.find((r) => r.id === "sam")?.status).toBe("unknown");
    expect(loading.find((r) => r.id === "gone")?.status).toBe("paused");
    expect(loading.every((r) => r.seen === "")).toBe(true);
  });
});

describe("branch manager scope", () => {
  const own: TeamOverview = { ...overview, members: [overview.members[1]] };
  const scopedRows = buildRows({ members, invites, shops, overview: own, now, scoped: true });
  const get = (id: string) => scopedRows.find((r) => r.id === id)!;

  it("keeps people with an overview entry", () => {
    expect(get("sam")).toMatchObject({ inScope: true, status: "off", seen: "Holiday until Wed 9 Dec" });
  });
  it("gives people outside the shop a blank line and a neutral status, never Active", () => {
    for (const id of ["james", "tina", "priya"]) {
      expect(get(id)).toMatchObject({ inScope: false, status: "unknown", seen: "" });
    }
  });
  it("still shows paused people as paused", () => {
    expect(get("gone")).toMatchObject({ inScope: false, status: "paused" });
  });
  it("leaves invites alone", () => {
    expect(get("ellie")).toMatchObject({ inScope: true, status: "invited" });
  });
  it("admins keep everyone in scope", () => {
    expect(rows.every((r) => r.inScope)).toBe(true);
  });
});

describe("filters and search", () => {
  it("All returns everyone", () => {
    expect(filterRows(rows, "all", "")).toHaveLength(7);
  });
  it("shop filter includes people in several shops and invites to that shop", () => {
    expect(filterRows(rows, shopFilter("d"), "").map((r) => r.id)).toEqual(["tina", "sam", "gone", "ellie"]);
    expect(filterRows(rows, shopFilter("h"), "").map((r) => r.id)).toEqual(["tina"]);
  });
  it("Homeworkers includes homeworker invites", () => {
    expect(filterRows(rows, "home", "").map((r) => r.id)).toEqual(["priya", "anon"]);
  });
  it("Invites and Paused", () => {
    expect(filterRows(rows, "invites", "").map((r) => r.id)).toEqual(["ellie", "anon"]);
    expect(filterRows(rows, "paused", "").map((r) => r.id)).toEqual(["gone"]);
  });
  it("search matches name and email in any case, trimmed", () => {
    expect(filterRows(rows, "all", "  TINA ").map((r) => r.id)).toEqual(["tina"]);
    expect(filterRows(rows, "all", "ellie@X").map((r) => r.id)).toEqual(["ellie"]);
    expect(filterRows(rows, "all", "zzz")).toEqual([]);
  });
  it("combines filter and search", () => {
    expect(filterRows(rows, shopFilter("d"), "sam").map((r) => r.id)).toEqual(["sam"]);
  });
  it("builds the chips: All, shops, Homeworkers, Invites, Paused", () => {
    expect(filterChips(shops).map((c) => c.label)).toEqual(["All", "Houghton", "Durham", "Homeworkers", "Invites", "Paused"]);
  });
});

describe("small helpers", () => {
  it("writes the shown count line", () => {
    expect(teamSub(3, 7)).toBe("3 of 7 shown. Click Manage to change a role or access.");
  });
  it("selects the picked row, else the first VISIBLE row, else nothing", () => {
    const visible = filterRows(rows, shopFilter("d"), "");
    expect(selectedRow(rows, visible, "sam")?.id).toBe("sam");
    expect(selectedRow(rows, visible, "missing")?.id).toBe("tina");
    expect(selectedRow(rows, visible, null)?.id).toBe("tina");
    expect(selectedRow(rows, filterRows(rows, "all", "zzz"), null)).toBeNull();
    expect(selectedRow([], [], "x")).toBeNull();
  });
  it("makes initials from one, two or many words and blanks", () => {
    expect(initialsOf("Tina Hay")).toBe("TH");
    expect(initialsOf("cher")).toBe("C");
    expect(initialsOf("Mary Ann Smith")).toBe("MA");
    expect(initialsOf("  ")).toBe("?");
  });
  it("does not double the word shop", () => {
    expect(shopLabel("Houghton")).toBe("Houghton shop");
    expect(shopLabel("Durham Shop")).toBe("Durham Shop");
  });
});
