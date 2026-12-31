import { describe, expect, it } from "vitest";
import { NO_DATES, chooseDates, dueRangeError, dueRangeLabel, editDates, filterAfterDates, monthOptions, monthRange } from "./due-filter";

describe("monthOptions", () => {
  it("runs from the current London month forward 24 months", () => {
    const months = monthOptions("2026-12-30");
    expect(months).toHaveLength(25);
    expect(months[0]).toEqual({ value: "2026-12", label: "December 2026" });
    expect(months[1]).toEqual({ value: "2027-01", label: "January 2027" });
    expect(months[24]).toEqual({ value: "2028-12", label: "December 2028" });
  });
});

describe("chooseDates", () => {
  it("applies the whole month, leap years included", () => {
    expect(monthRange("2027-03")).toEqual({ from: "2027-03-01", to: "2027-03-31" });
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(chooseDates(NO_DATES, "2027-12")).toMatchObject({ dueFrom: "2027-12-01", dueTo: "2027-12-31" });
  });

  it("keeps the applied range when switching to custom, and Any date clears it", () => {
    const march = chooseDates(NO_DATES, "2027-03");
    expect(chooseDates(march, "custom")).toMatchObject({ choice: "custom", from: "2027-03-01", dueFrom: "2027-03-01", dueTo: "2027-03-31" });
    expect(chooseDates(NO_DATES, "custom")).toMatchObject({ dueFrom: null, dueTo: null });
    expect(chooseDates(march, "any")).toEqual(NO_DATES);
  });
});

describe("editDates", () => {
  const custom = chooseDates(NO_DATES, "custom");

  it("lets either end stay open", () => {
    expect(editDates(custom, { from: "2027-03-01" })).toMatchObject({ dueFrom: "2027-03-01", dueTo: null });
    expect(editDates(custom, { to: "2027-03-31" })).toMatchObject({ dueFrom: null, dueTo: "2027-03-31" });
  });

  it("does not apply a From after the To, and says why", () => {
    const good = editDates(custom, { from: "2027-03-10" });
    const bad = editDates(good, { to: "2027-03-01" });
    expect(dueRangeError(bad)).toBe("The From date must be on or before the To date.");
    expect(bad).toMatchObject({ to: "2027-03-01", dueFrom: "2027-03-10", dueTo: null });
    expect(dueRangeError(editDates(bad, { to: "2027-03-10" }))).toBeNull();
  });

  it("ignores a year that is still being typed", () => {
    const next = editDates(editDates(custom, { from: "2027-03-01" }), { to: "0002-03-31" });
    expect(dueRangeError(next)).toBeNull();
    expect(next.dueTo).toBeNull();
  });
});

describe("filterAfterDates", () => {
  const march = chooseDates(NO_DATES, "2027-03");

  it("moves a date-window chip to All owing and leaves All owing and Paid alone", () => {
    for (const f of ["due", "overdue", "week", "month"] as const) expect(filterAfterDates(f, march)).toBe("all");
    expect(filterAfterDates("all", march)).toBe("all");
    expect(filterAfterDates("paid", march)).toBe("paid");
  });

  it("stays put while no date is applied", () => {
    expect(filterAfterDates("due", chooseDates(NO_DATES, "custom"))).toBe("due");
    expect(filterAfterDates("week", NO_DATES)).toBe("week");
  });
});

describe("dueRangeLabel", () => {
  it("says which dates are applied", () => {
    expect(dueRangeLabel(chooseDates(NO_DATES, "2027-03"))).toBe("due 1 Mar to 31 Mar 2027");
    expect(dueRangeLabel({ dueFrom: "2026-12-01", dueTo: "2027-01-31" })).toBe("due 1 Dec 2026 to 31 Jan 2027");
    expect(dueRangeLabel({ dueFrom: "2027-03-01", dueTo: null })).toBe("due from 1 Mar 2027");
    expect(dueRangeLabel({ dueFrom: null, dueTo: "2027-03-31" })).toBe("due up to 31 Mar 2027");
    expect(dueRangeLabel(NO_DATES)).toBe("");
  });
});
