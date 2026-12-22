import { describe, expect, it } from "vitest";
import type { IsellOperatorAliasView } from "../types";
import { aliasLine, sortedAliases } from "./operator-aliases";

const a = (supplierText: string, operatorName: string, id = supplierText): IsellOperatorAliasView => ({ id, supplierText, operatorId: "op", operatorName, createdAt: "2026-12-21T12:00:00.000Z" });

describe("remembered operators list", () => {
  it("shows the iSell name and the Travana operator", () => {
    expect(aliasLine(a("Easyjet Holidays Limited", "easyJet"))).toBe("Easyjet Holidays Limited → easyJet");
  });
  it("sorts by iSell name, ignoring case, without changing the input", () => {
    const input = [a("tui uk limited", "TUI"), a("Easyjet Holidays Limited", "easyJet"), a("Jet2 Holidays", "Jet2")];
    expect(sortedAliases(input).map((x) => x.supplierText)).toEqual(["Easyjet Holidays Limited", "Jet2 Holidays", "tui uk limited"]);
    expect(input[0].supplierText).toBe("tui uk limited");
  });
});
