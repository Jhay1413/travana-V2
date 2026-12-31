import { describe, expect, it } from "vitest";
import type { UsageDay, UsageMetricMonth, UsageMonthView } from "../types";
import * as view from "./usage-view";

const CURRENT = { month: "2026-12", isCurrentMonth: true, todayDay: 15, daysInMonth: 31 };
const PAST = { month: "2026-11", isCurrentMonth: false, todayDay: 30, daysInMonth: 30 };

function metric(over: Partial<UsageMetricMonth> = {}): UsageMetricMonth {
  return {
    metric: "whatsapp",
    label: "WhatsApp messages",
    used: 600,
    allowance: 1000,
    allowanceSource: "plan",
    pricePence: 4,
    projection: 1240,
    extraSoFarPence: 0,
    projectedExtraPence: 960,
    status: "will_go_over",
    daily: [],
    byType: [],
    byAgent: [],
    ...over,
  };
}

const days = (count: number, perDay: number, upTo: number): UsageDay[] => {
  let total = 0;
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1 <= upTo ? perDay : 0;
    total += n;
    return { date: `2026-12-${String(i + 1).padStart(2, "0")}`, day: i + 1, count: n, total };
  });
};

describe("formatting", () => {
  it("shows pence as pounds and small unit prices as pence", () => {
    expect(view.formatPounds(123456)).toBe("£1,234.56");
    expect(view.formatUnitPrice(4)).toBe("4p");
    expect(view.formatUnitPrice(125)).toBe("£1.25");
    expect(view.formatNumber(1240)).toBe("1,240");
  });

  it("makes initials from the first and last word", () => {
    expect(view.initials("James Love")).toBe("JL");
    expect(view.initials("Automatic")).toBe("A");
    expect(view.initials("Mary Jane Watson")).toBe("MW");
    expect(view.initials("")).toBe("");
  });

  it("handles months across a year end", () => {
    expect(view.shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(view.shiftMonth("2026-12", -6)).toBe("2026-06");
    expect(view.monthLabel("2026-12")).toBe("December 2026");
    expect(view.historyMonthLabel("2026-11", "2026-12")).toBe("November");
    expect(view.historyMonthLabel("2025-11", "2026-01")).toBe("November 2025");
    expect(view.longDate("2026-11-03")).toBe("3 November 2026");
    expect(view.monthEndLabel("2026-12", 31)).toBe("31 Dec");
    expect(view.monthSubLabel(CURRENT)).toBe("So far, to 15 December");
    expect(view.monthSubLabel(PAST)).toBe("Final figures");
  });
});

describe("cards", () => {
  it("words the status pill, and shows none without a figure or allowance", () => {
    expect(view.statusPill(metric({ status: "over" }))?.text).toBe("Over");
    expect(view.statusPill(metric())?.text).toBe("Will go over");
    expect(view.statusPill(metric({ status: "on_track" }))?.text).toBe("On track");
    expect(view.statusPill(metric({ allowance: null }))).toBeNull();
    expect(view.statusPill(metric({ used: null }))).toBeNull();
  });

  it("shows a dash for an untracked month and says when there is no allowance", () => {
    expect(view.usedText(null)).toBe("—");
    expect(view.allowanceText(null)).toBe("No allowance set");
    expect(view.allowanceText(1000)).toBe("of 1,000");
    expect(view.allowanceText(null, "unlimited")).toBe("Unlimited");
  });

  it("colours the bar by how close it is", () => {
    expect(view.progressBar("whatsapp", 500, 1000)).toEqual({ width: 50, color: "#047857" });
    expect(view.progressBar("whatsapp", 900, 1000)).toEqual({ width: 90, color: "#F59E0B" });
    // Exactly at the allowance is not over.
    expect(view.progressBar("whatsapp", 1000, 1000)).toEqual({ width: 100, color: "#F59E0B" });
    expect(view.progressBar("whatsapp", 1500, 1000)).toEqual({ width: 100, color: "#EF4444" });
    expect(view.progressBar("sms", 1, 0)).toEqual({ width: 100, color: "#EF4444" });
    expect(view.progressBar("sms", 0, 0)).toEqual({ width: 0, color: "#1D4ED8" });
    expect(view.progressBar("sms", null, 10)).toBeNull();
    expect(view.progressBar("sms", 5, null)).toBeNull();
  });

  it("places the pace marker in the current month only", () => {
    expect(view.paceMarker(CURRENT)).toBe(48);
    expect(view.paceMarker(PAST)).toBeNull();
  });

  it("says what is left and how long", () => {
    expect(view.leftText(metric(), CURRENT)).toBe("400 left · 16 days to go");
    expect(view.leftText(metric({ used: 1000 }), CURRENT)).toBe("0 left · 16 days to go");
    expect(view.leftText(metric({ used: 1060 }), CURRENT)).toBe("60 over allowance");
    expect(view.leftText(metric(), PAST)).toBe("400 left");
    expect(view.leftText(metric({ allowance: null }), CURRENT)).toBe("16 days to go");
    expect(view.leftText(metric({ allowance: null }), PAST)).toBe("");
    expect(view.leftText(metric({ used: null }), PAST)).toBe("");
    expect(view.leftText(metric(), { ...CURRENT, todayDay: 30 })).toBe("400 left · 1 day to go");
  });

  it("projects the current month and only reports a past one", () => {
    expect(view.projectionText(metric(), CURRENT)).toEqual({ text: "About 1,240 by 31 Dec", color: "#B91C1C" });
    expect(view.projectionText(metric({ projection: 900 }), CURRENT).color).toBe("#047857");
    expect(view.projectionText(metric({ allowance: null }), CURRENT).color).toBe("#4B5563");
    expect(view.projectionText(metric({ projection: null }), PAST)).toEqual({ text: "Stayed within", color: "#047857" });
    expect(view.projectionText(metric({ used: 1001, projection: null }), PAST).text).toBe("Went over");
    expect(view.projectionText(metric({ allowance: null }), PAST).text).toBe("");
    expect(view.projectionText(metric({ used: null }), PAST).text).toBe("");
  });

  it("words the cost line as an estimate", () => {
    expect(view.costLine(metric(), CURRENT)).toBe("No estimated extra yet, about £9.60 by month end at 4p each");
    expect(view.costLine(metric({ used: 1100, extraSoFarPence: 400 }), CURRENT)).toBe(
      "Estimated extra so far: £4.00, about £9.60 by month end at 4p each",
    );
    expect(view.costLine(metric({ projection: 900 }), CURRENT)).toBe("No estimated extra so far");
    expect(view.costLine(metric({ used: 1100, extraSoFarPence: 400 }), PAST)).toBe("Estimated extra: £4.00 at 4p each");
    expect(view.costLine(metric({ used: 1000 }), PAST)).toBe("No estimated extra");
    expect(view.costLine(metric({ pricePence: null }), CURRENT)).toBe("No price per extra set");
    expect(view.costLine(metric({ allowance: null }), CURRENT)).toBe("");
    expect(view.costLine(metric({ used: null }), PAST)).toBe("");
  });
});

describe("overBanner", () => {
  const month = (metrics: UsageMetricMonth[], over: Partial<UsageMonthView> = {}): UsageMonthView => ({
    ...CURRENT,
    planName: "Agency",
    breakdownFrom: null,
    metrics,
    ...over,
  });

  it("picks the first metric over its allowance", () => {
    const banner = view.overBanner(
      month([metric(), metric({ metric: "sms", used: 510, allowance: 500, pricePence: 3, projectedExtraPence: 1581 })]),
    );
    expect(banner).toEqual({
      metric: "sms",
      button: "See texts usage",
      text: "You’re 10 text messages over your allowance with 16 days to go. At this pace that’s an estimated £15.81 extra, at 3p each. Travana doesn’t bill extras yet.",
    });
  });

  it("leaves the money out when there is no price", () => {
    expect(view.overBanner(month([metric({ used: 1001, pricePence: null })]))?.text).toBe(
      "You’re 1 WhatsApp messages over your allowance with 16 days to go.",
    );
  });

  it("is absent at the allowance, without one, and in a past month", () => {
    expect(view.overBanner(month([metric({ used: 1000 })]))).toBeNull();
    expect(view.overBanner(month([metric({ used: 5000, allowance: null })]))).toBeNull();
    expect(view.overBanner(month([metric({ used: 5000 })], { isCurrentMonth: false }))).toBeNull();
  });
});

describe("chartModel", () => {
  it("draws the running total and stripes the days to come", () => {
    const model = view.chartModel(metric({ daily: days(31, 10, 15), allowance: 1000 }), CURRENT);
    expect(model.bars).toHaveLength(31);
    expect(model.allowanceLine).toBe(87);
    expect(model.bars[14]).toMatchObject({ projected: false, tip: "15 Dec: 150 used by then", height: 13 });
    expect(model.bars[30]).toMatchObject({ projected: true, tip: "31 Dec: about 310 at this pace", label: "31" });
    expect(model.bars.filter((b) => b.label).map((b) => b.label)).toEqual(["1", "6", "11", "16", "21", "26", "31"]);
  });

  it("marks days past the allowance and has no projection in a past month", () => {
    const model = view.chartModel(metric({ daily: days(30, 10, 30), allowance: 100 }), PAST);
    expect(model.bars.some((b) => b.projected)).toBe(false);
    expect(model.bars[9]!.over).toBe(false);
    expect(model.bars[10]!.over).toBe(true);
  });

  it("copes with no allowance and no usage", () => {
    const model = view.chartModel(metric({ daily: days(31, 0, 15), allowance: null }), CURRENT);
    expect(model.allowanceLine).toBeNull();
    expect(model.bars.every((b) => b.height === 2 && !b.over)).toBe(true);
  });
});

describe("breakdownState", () => {
  it("notes when the breakdowns began", () => {
    const some = { daily: days(31, 1, 15) };
    expect(view.breakdownState("2026-12", "2026-12-01", some)).toEqual({ hasFigures: true, note: null });
    expect(view.breakdownState("2026-12", "2026-12-10", some).note).toBe(
      "Day-by-day, by-type and by-agent figures start on 10 December 2026.",
    );
    expect(view.breakdownState("2026-11", "2026-12-10", { daily: [] }).hasFigures).toBe(false);
    expect(view.breakdownState("2026-12", null, { daily: [] }).note).toContain("once usage is recorded");
  });
});

describe("history, fit and allowance", () => {
  it("turns a month over the allowance red", () => {
    expect(view.historyCell({ used: 1060, allowance: 1000, over: true })).toEqual({ text: "1,060 / 1,000", color: "#B91C1C", weight: 600 });
    expect(view.historyCell({ used: null, allowance: 60, over: false }).text).toBe("—");
    expect(view.historyCell({ used: 5, allowance: null, over: false }).text).toBe("5");
    expect(view.historyExtra(0)).toBe("—");
    expect(view.historyExtra(2400)).toBe("£24.00");
  });

  it("only says the allowances are included in the plan when none is the agency's own", () => {
    expect(view.allowanceIntro("Agency", [metric(), metric({ allowanceSource: null })])).toBe("Included in Travana Agency every month. Resets on the 1st.");
    expect(view.allowanceIntro("Agency", [metric(), metric({ allowanceSource: "agency" })])).toBe("Your monthly allowances on Travana Agency. Resets on the 1st.");
  });

  it("disables the email switches until loaded, while saving, and for a Super Admin signed in as the agency", () => {
    expect(view.alertSwitchDisabled({ viewOnly: false }, false)).toBe(false);
    expect(view.alertSwitchDisabled({ viewOnly: true }, false)).toBe(true);
    expect(view.alertSwitchDisabled({ viewOnly: false }, true)).toBe(true);
    expect(view.alertSwitchDisabled(undefined, false)).toBe(true);
  });

  it("colours the verdict", () => {
    expect(view.verdictColor("stay")).toBe("#047857");
    expect(view.verdictColor("top_plan")).toBe("#047857");
    expect(view.verdictColor("consider_upgrade")).toBe("#B45309");
  });

  it("lists an allowance and its price", () => {
    expect(view.allowanceRow(metric())).toEqual({ allowance: "1,000 a month", price: "then 4p each", note: null });
    expect(view.allowanceRow(metric({ allowanceSource: "agency" })).note).toBe("(your own allowance)");
    expect(view.allowanceRow(metric({ pricePence: null })).price).toBeNull();
    expect(view.allowanceRow(metric({ allowance: null, allowanceSource: null }))).toEqual({ allowance: "No allowance set", price: null, note: null });
    expect(view.allowanceRow(metric({ allowance: null, allowanceSource: "unlimited" }))).toEqual({ allowance: "Unlimited", price: null, note: null });
    expect(view.progressBar("whatsapp", 5000, null)).toBeNull();
    expect(view.shareWidth(5, 10)).toBe(50);
    expect(view.shareWidth(0, 0)).toBe(0);
  });
});
