import { describe, expect, it } from "vitest";
import type { TeamOverview, TeamRow } from "../types";
import { buildKpis, shopCovered, shopPeopleLine } from "./team-kpis";

const row = (over: Partial<TeamRow>): TeamRow => ({
  id: "x", kind: "member", name: "Person One", email: "p@x.com", roles: ["agent"], shopIds: [], worksFrom: "", homeworker: false, status: "active", seen: "", inScope: true, ...over,
});
const person = (userId: string, name: string, offToday = false, otherShops: string[] = []) => ({ userId, name, offToday, otherShops });
const ov = (shops: TeamOverview["shops"]): TeamOverview => ({ today: "2026-12-08", members: [], shops });
const get = (kpis: ReturnType<typeof buildKpis>, key: string) => kpis.find((k) => k.key === key)!;

describe("buildKpis", () => {
  const rows = [
    row({ id: "1", name: "James Love", roles: ["org_admin"] }),
    row({ id: "2", name: "Sam Patel", status: "off" }),
    row({ id: "3", name: "Priya Shah", roles: ["homeworker"], homeworker: true }),
    row({ id: "4", name: "Paused Pat", status: "paused" }),
    row({ id: "5", kind: "invite", name: "Ellie", status: "invited" }),
  ];

  it("counts members (not invites) and splits shops from homeworkers", () => {
    const k = get(buildKpis(rows, undefined), "members");
    expect(k.value).toBe("4");
    expect(k.sub).toBe("3 in shops · 1 homeworkers");
  });

  it("working today excludes leave and paused, and names who is off", () => {
    const k = get(buildKpis(rows, ov([])), "working");
    expect(k.value).toBe("2");
    expect(k.sub).toBe("Sam off today");
  });

  it("says Everyone is in when nobody is off", () => {
    const k = get(buildKpis([row({ id: "1" })], ov([])), "working");
    expect(k.sub).toBe("Everyone is in");
  });

  it("shows a dash for working today until the overview is there", () => {
    expect(get(buildKpis(rows, undefined), "working")).toMatchObject({ value: "–", sub: "" });
  });

  it("counts only people with data in scope (branch manager view)", () => {
    const scoped = [
      row({ id: "1", name: "In Shop" }),
      row({ id: "2", name: "Other Shop", status: "unknown", inScope: false }),
      row({ id: "3", name: "Other Home", homeworker: true, status: "unknown", inScope: false }),
    ];
    const kpis = buildKpis(scoped, ov([]));
    expect(get(kpis, "members").value).toBe("1");
    expect(get(kpis, "working").value).toBe("1");
    expect(get(kpis, "working").sub).toBe("Everyone is in");
  });

  it("counts invites", () => {
    const k = get(buildKpis(rows, undefined), "invites");
    expect(k.value).toBe("1");
    expect(k.sub).toBe("Not yet accepted");
  });

  it("handles an empty team", () => {
    const kpis = buildKpis([], ov([]));
    expect(get(kpis, "members").value).toBe("0");
    expect(get(kpis, "working").value).toBe("0");
    expect(get(kpis, "working").sub).toBe("Everyone is in");
    expect(get(kpis, "invites").value).toBe("0");
  });

  it("shops: some need cover (red)", () => {
    const k = get(buildKpis(rows, ov([
      { branchId: "h", name: "Houghton", covered: true, people: [person("1", "James")] },
      { branchId: "d", name: "Durham", covered: false, people: [person("2", "Sam", true)] },
    ])), "shops");
    expect(k.value).toBe("1 of 2");
    expect(k.sub).toBe("Durham needs cover");
    expect(k.tone).toBe("bad");
  });

  it("shops: several need cover", () => {
    const k = get(buildKpis(rows, ov([
      { branchId: "h", name: "Houghton", covered: false, people: [person("1", "James", true)] },
      { branchId: "d", name: "Durham", covered: false, people: [] },
    ])), "shops");
    expect(k.value).toBe("0 of 2");
    expect(k.sub).toBe("Houghton, Durham need cover");
  });

  it("shops: everyone is in (green)", () => {
    const k = get(buildKpis(rows, ov([{ branchId: "h", name: "Houghton", covered: true, people: [person("1", "James")] }])), "shops");
    expect(k.value).toBe("1 of 1");
    expect(k.sub).toBe("Every shop has someone in");
    expect(k.tone).toBe("good");
  });

  it("shops: a shop with nobody is never covered even if flagged", () => {
    expect(shopCovered({ branchId: "h", name: "H", covered: true, people: [] })).toBe(false);
  });

  it("shops: no shops at all, and no overview yet", () => {
    expect(get(buildKpis(rows, ov([])), "shops")).toMatchObject({ value: "0 of 0", sub: "No shops yet", tone: "white" });
    expect(get(buildKpis(rows, undefined), "shops").value).toBe("–");
  });
});

describe("shopPeopleLine", () => {
  it("lists people with off and also-at notes", () => {
    expect(shopPeopleLine({ branchId: "d", name: "Durham", covered: true, people: [person("1", "Tina Hay", false, ["Houghton"]), person("2", "Sam Patel", true), person("3", "Lee")] }))
      .toBe("Tina Hay (also at Houghton) · Sam Patel (off) · Lee");
  });
  it("says No one assigned for an empty shop", () => {
    expect(shopPeopleLine({ branchId: "d", name: "Durham", covered: false, people: [] })).toBe("No one assigned");
  });
});
