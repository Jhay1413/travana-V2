import { describe, expect, it } from "vitest";
import { balancesHref, branchFromSearch, breadcrumbRoot } from "./tabs";

describe("departures breadcrumb", () => {
  it("uses the manager breadcrumb root for branch managers", () => {
    expect(breadcrumbRoot(true)).toEqual({ label: "Home", href: "/agency/overview" });
    expect(breadcrumbRoot(false)).toEqual({ label: "Dashboard", href: "/branch-overview" });
  });
});

describe("branch support on the balances link", () => {
  const ID = "5b9d7c1e-6f0a-4c3e-8d2b-1a2b3c4d5e6f";
  it("builds the link with the picked shop and reads it back; junk means the whole agency", () => {
    expect(balancesHref()).toBe("/agency/balances");
    expect(balancesHref(ID)).toBe(`/agency/balances?branchId=${ID}`);
    expect(branchFromSearch(`branchId=${ID}`)).toBe(ID);
    expect(branchFromSearch("branchId=nope")).toBeUndefined();
    expect(branchFromSearch("")).toBeUndefined();
  });
});
