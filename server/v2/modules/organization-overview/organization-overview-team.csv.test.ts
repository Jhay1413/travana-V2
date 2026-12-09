import { describe, it, expect } from "vitest";
import { buildTeamSalesCsv, slugifyBranchName, teamSalesFilename, TEAM_SALES_CSV_HEADERS } from "./organization-overview-team.csv";
import type { PeriodFigures, TeamSalesResponse, TeamSalesRow } from "./organization-overview-team.types";

const fig = (profit: number, sales: number, bookings: number): PeriodFigures => ({ profit, sales, bookings });

function row(over: Partial<TeamSalesRow>): TeamSalesRow {
  return {
    id: "a", name: "Ann", firstName: "Ann", avatarUrl: null, isHomeworker: false, branches: [{ id: "b", name: "Leeds" }],
    today: fig(10, 100, 1), week: fig(20, 200, 2), month: fig(30.5, 300, 3), avgPerBooking: 10.1666, target: 100, toGo: 69.5,
    ...over,
  };
}

function data(rows: TeamSalesRow[], unassigned = { today: fig(0, 0, 0), week: fig(0, 0, 0), month: fig(0, 0, 0) }): TeamSalesResponse {
  return {
    rows,
    unassigned,
    totals: { today: fig(10, 100, 1), week: fig(20, 200, 2), month: fig(30.5, 300, 3), avgPerBooking: 10.17, target: 100, toGo: 69.5 },
  };
}

describe("buildTeamSalesCsv", () => {
  it("starts with a BOM, uses CRLF, ends with a newline and has the header row", () => {
    const csv = buildTeamSalesCsv(data([row({})]));
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.endsWith("\r\n")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe(TEAM_SALES_CSV_HEADERS.join(","));
    expect(lines).toHaveLength(4); // header, Ann, Team total, trailing empty
    expect(lines[1]).toBe("Ann,Shop staff,Leeds,10.00,100.00,1,20.00,200.00,2,30.50,300.00,3,10.17,100.00,69.50");
    expect(lines[2].startsWith("Team total,,,")).toBe(true);
  });

  it("labels homeworkers, joins branches and blanks target and to-go when no target is set", () => {
    const csv = buildTeamSalesCsv(data([row({ isHomeworker: true, target: 0, toGo: 0, branches: [{ id: "1", name: "A" }, { id: "2", name: "B" }] })]));
    const line = csv.split("\r\n")[1];
    expect(line.startsWith('Ann,Homeworker,A; B,')).toBe(true);
    expect(line.endsWith(",10.17,,")).toBe(true);
  });

  it("quotes commas, quotes and newlines", () => {
    const csv = buildTeamSalesCsv(data([row({ name: 'Smith, "Jo"\nX' })]));
    expect(csv).toContain('"Smith, ""Jo""\nX",');
  });

  it("neutralises formula-looking names but keeps negative numbers as numbers", () => {
    const csv = buildTeamSalesCsv(
      data([row({ name: "=SUM(A1)" }), row({ name: "@x" }), row({ name: "+1 evil" }), row({ name: "-cmd", month: fig(-5, 0, 1) })]),
    );
    const lines = csv.split("\r\n");
    expect(lines[1].startsWith("'=SUM(A1),")).toBe(true);
    expect(lines[2].startsWith("'@x,")).toBe(true);
    expect(lines[3].startsWith("'+1 evil,")).toBe(true);
    expect(lines[4].startsWith("'-cmd,")).toBe(true);
    expect(lines[4]).toContain(",-5.00,");
  });

  it("has no Other / unassigned row, and the Team total stays the server's true total", () => {
    expect(buildTeamSalesCsv(data([row({})]))).not.toContain("Other / unassigned");
    const csv = buildTeamSalesCsv(data([row({})], { today: fig(1, 2, 1), week: fig(0, 0, 0), month: fig(0, 0, 0) }));
    expect(csv).not.toContain("Other / unassigned");
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(4); // header, Ann, Team total, trailing empty
    expect(lines[2].startsWith("Team total,,,10.00,100.00,1,20.00,200.00,2,30.50,300.00,3,")).toBe(true);
  });
});

describe("teamSalesFilename / slugifyBranchName", () => {
  it("org-wide keeps the plain name", () => {
    expect(teamSalesFilename("2026-12-08")).toBe("team-sales-2026-12-08.csv");
    expect(teamSalesFilename("2026-12-08", null)).toBe("team-sales-2026-12-08.csv");
  });
  it("a branch adds a lower-case letters/digits/hyphens slug", () => {
    expect(teamSalesFilename("2026-12-08", "Leeds City Centre")).toBe("team-sales-leeds-city-centre-2026-12-08.csv");
    expect(slugifyBranchName("  St. Mary's / Branch #2 ")).toBe("st-mary-s-branch-2");
  });
  it("caps the slug at 40 characters without a trailing hyphen", () => {
    const slug = slugifyBranchName("a".repeat(39) + " b" + "c".repeat(10));
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith("-")).toBe(false);
    expect(slugifyBranchName("x".repeat(60))).toHaveLength(40);
  });
  it("falls back to the plain name when nothing usable is left, and strips path characters", () => {
    expect(teamSalesFilename("2026-12-08", "日本 !!")).toBe("team-sales-2026-12-08.csv");
    expect(slugifyBranchName('../..\\evil"name')).toBe("evil-name");
  });
});
