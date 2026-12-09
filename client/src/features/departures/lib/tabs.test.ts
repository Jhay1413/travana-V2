import { describe, expect, it } from "vitest";
import { makeRow } from "./fixtures";
import { adjacentTab, balancesHref, branchFromSearch, breadcrumbRoot, tabCounts, tabFromPath, tabPath } from "./tabs";

describe("departure tabs", () => {
  it("maps paths and tabs both ways", () => {
    expect(tabFromPath("/agency/departures")).toBe("tickets");
    expect(tabFromPath("/agency/departures/balances")).toBe("balances");
    expect(tabFromPath("/agency/departures/balances/")).toBe("balances");
    expect(tabPath("tickets")).toBe("/agency/departures");
    expect(tabPath("balances")).toBe("/agency/departures/balances");
  });

  it("wraps around for the arrow keys", () => {
    expect(adjacentTab("tickets")).toBe("balances");
    expect(adjacentTab("balances")).toBe("tickets");
  });

  it("counts not completed trips and not fully paid bookings", () => {
    const rows = [makeRow({ checks: { completed: true, fullyPaid: true } }), makeRow({ checks: { fullyPaid: true } }), makeRow()];
    expect(tabCounts(rows)).toEqual({ tickets: 2, balances: 1 });
  });

  it("uses the manager breadcrumb root for branch managers", () => {
    expect(breadcrumbRoot(true)).toEqual({ label: "Admin Dashboard", href: "/agency/overview" });
    expect(breadcrumbRoot(false)).toEqual({ label: "Dashboard", href: "/branch-overview" });
  });
});

describe("branch support on the balances link", () => {
  const ID = "5b9d7c1e-6f0a-4c3e-8d2b-1a2b3c4d5e6f";
  it("builds the link with the picked shop and reads it back; junk means the whole agency", () => {
    expect(balancesHref()).toBe("/agency/departures/balances");
    expect(balancesHref(ID)).toBe(`/agency/departures/balances?branchId=${ID}`);
    expect(branchFromSearch(`branchId=${ID}`)).toBe(ID);
    expect(branchFromSearch("branchId=nope")).toBeUndefined();
    expect(branchFromSearch("")).toBeUndefined();
  });
});
