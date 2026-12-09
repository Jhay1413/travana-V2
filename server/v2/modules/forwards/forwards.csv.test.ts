import { describe, it, expect } from "vitest";
import { buildForwardsCsv, FORWARDS_CSV_HEADERS } from "./forwards.csv";
import type { ForwardsOverview } from "./forwards.types";

const month = (over: Partial<ForwardsOverview["months"][number]> = {}) => ({
  month: "2026-12", travelFrom: "2027-01-26", travelTo: "2027-02-25", bookings: 2, sales: 1000.5, commission: 100,
  commissionPaid: 40, commissionUnpaid: 60, bookingsUnpaid: 1, lastYearCommission: null, target: null, breakEven: null, ...over,
});

function data(months: ReturnType<typeof month>[]): ForwardsOverview {
  return {
    months,
    next12: { commission: 100, lastYearCommission: null, bookings: 2 },
    balances: { commissionPaid: 40, commissionUnpaid: 60 },
  } as unknown as ForwardsOverview;
}

describe("buildForwardsCsv", () => {
  it("has BOM, CRLF, the header row, month rows and a Total row", () => {
    const csv = buildForwardsCsv(data([month({ breakEven: 3000, target: 5000, lastYearCommission: 0 })]));
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice("\uFEFF".length).split("\r\n");
    expect(lines[0]).toBe(FORWARDS_CSV_HEADERS.join(","));
    expect(lines[1]).toBe("2026-12,2027-01-26,2027-02-25,2,1000.50,100.00,40.00,60.00,3000.00,5000.00,0.00");
    expect(lines[2]).toBe("Total,,,2,1000.50,100.00,40.00,60.00,,,");
    expect(csv.endsWith("\r\n")).toBe(true);
  });
  it("has Break-even before Target in the header", () => {
    expect(FORWARDS_CSV_HEADERS.slice(-3)).toEqual(["Break-even", "Target", "Same month last year"]);
  });
  it("leaves break-even, target and last year blank when null", () => {
    const lines = buildForwardsCsv(data([month()])).slice("\uFEFF".length).split("\r\n");
    expect(lines[1].endsWith("60.00,,,")).toBe(true);
  });
});
