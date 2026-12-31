import { describe, expect, it } from "vitest";
import { isellRowButton } from "./isell-check-row";

const base = { clientName: "Karen Lowe", hasHaysRef: true, pending: false, requested: false };

describe("isellRowButton", () => {
  it("can be pressed when the booking has a HAY reference", () => {
    expect(isellRowButton(base)).toEqual({ label: "Check iSell", ariaLabel: "Check iSell for Karen Lowe", disabled: false, tooltip: null });
  });

  it("is disabled with the reason without a HAY reference", () => {
    expect(isellRowButton({ ...base, hasHaysRef: false })).toMatchObject({
      label: "Check iSell",
      disabled: true,
      tooltip: "Add a HAY reference to this booking first",
    });
  });

  it("says it is requesting while the press is in flight", () => {
    expect(isellRowButton({ ...base, pending: true })).toMatchObject({ label: "Requesting...", disabled: true, tooltip: null });
  });

  it("stays disabled as Requested after a successful press", () => {
    expect(isellRowButton({ ...base, requested: true })).toMatchObject({
      label: "Requested",
      ariaLabel: "iSell check requested for Karen Lowe",
      disabled: true,
    });
  });
});
