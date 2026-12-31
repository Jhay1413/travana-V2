import { describe, expect, it } from "vitest";
import type { IsellOverrideView } from "../types";
import { overrideChanges, overrideResetNote, profitHint } from "./isell-override";

const view = (over: Partial<IsellOverrideView> = {}): IsellOverrideView => ({
  available: true,
  checkId: "c1",
  before: { totalPence: 200000, commissionPence: 20000, dueDate: "2027-05-01", discountPence: 0, serviceChargePence: 0 },
  after: { totalPence: 240000, commissionPence: 20000, dueDate: "2027-05-01" },
  dueDateNote: null,
  block: null,
  reason: null,
  ...over,
});

describe("overrideChanges", () => {
  it("lists only the figures that change, Travana now and iSell", () => {
    expect(overrideChanges(view())).toEqual([{ field: "total", label: "Total price", from: "£2,000", to: "£2,400" }]);
  });

  it("lists commission, due date, and a discount or service charge becoming £0", () => {
    const v = view({
      before: { totalPence: 240000, commissionPence: 20000, dueDate: "2027-05-01", discountPence: 5000, serviceChargePence: 1000 },
      after: { totalPence: 240000, commissionPence: 30000, dueDate: "2027-06-01" },
    });
    expect(overrideChanges(v).map((c) => [c.field, c.to])).toEqual([
      ["commission", "£300"],
      ["dueDate", expect.any(String)],
      ["discount", "£0"],
      ["serviceCharge", "£0"],
    ]);
    expect(overrideResetNote(v)).toBe("The discount and service charge on this booking will become £0.");
  });

  it("says nothing about a discount or service charge that is already zero", () => {
    expect(overrideResetNote(view())).toBeNull();
    expect(overrideChanges(view({ before: null, after: null }))).toEqual([]);
  });
});

describe("profitHint", () => {
  it("shows the reason when the profit has not been read or the extras are too big, not otherwise", () => {
    expect(profitHint(view({ block: "no_profit", reason: "Press Check iSell now to read iSell's profit first." }))).toBe("Press Check iSell now to read iSell's profit first.");
    expect(profitHint(view({ block: "extras_exceed", reason: "Too big" }))).toBe("Too big");
    for (const block of ["no_check", "no_access", "not_live", "matches"] as const) expect(profitHint(view({ block, reason: "x" }))).toBeNull();
  });
});
