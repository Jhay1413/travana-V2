import { describe, expect, it } from "vitest";
import { BALANCES_PATH, balanceDrawerHref, balancesHref } from "./balance-links";

describe("balance links", () => {
  it("builds the page, shop and drawer links", () => {
    expect(BALANCES_PATH).toBe("/agency/balances");
    expect(balancesHref()).toBe("/agency/balances");
    expect(balancesHref("b1")).toBe("/agency/balances?branchId=b1");
    expect(balanceDrawerHref("a b")).toBe("/agency/balances?booking=a%20b");
  });
});
