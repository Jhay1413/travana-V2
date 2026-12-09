import { describe, expect, it } from "vitest";
import { buildBalances } from "./balances-model";

describe("buildBalances", () => {
  const n = { within7Days: 3, days8to14: 1, laterThisMonth: 2, afterThisMonth: 5, total: 11 };

  it("builds the four rows in the reference order and colours", () => {
    const m = buildBalances(n, "December");
    expect(m.subtitle).toBe("11 bookings past their final balance date, not marked fully paid");
    expect(m.rows.map((r) => r.label)).toEqual([
      "Leaving in the next 7 days",
      "Leaving in 8 to 14 days",
      "Leaving later this month",
      "Leaving after December",
    ]);
    expect(m.rows.map((r) => r.tone)).toEqual(["red", "amber", "blue", "slate"]);
    expect(m.rows.map((r) => r.sub)).toEqual(["3 bookings", "1 booking", "2 bookings", "5 bookings"]);
    expect(m.rows.map((r) => r.count)).toEqual([3, 1, 2, 5]);
  });

  it("describes the bar for screen readers", () => {
    expect(buildBalances(n, "December").ariaLabel).toBe(
      "leaving in the next 7 days 3 bookings, leaving in 8 to 14 days 1 booking, leaving later this month 2 bookings, leaving after December 5 bookings",
    );
  });

  it("labels the button by what is leaving in the next 7 days", () => {
    expect(buildBalances(n, "December").buttonLabel).toBe("Chase the 3 leaving in the next 7 days");
    expect(buildBalances({ ...n, within7Days: 0 }, "December").buttonLabel).toBe("Open balances list");
  });

  it("uses the singular subtitle", () => {
    expect(buildBalances({ within7Days: 0, days8to14: 0, laterThisMonth: 0, afterThisMonth: 1, total: 1 }, "May").subtitle).toBe("1 booking past their final balance date, not marked fully paid");
  });
});
