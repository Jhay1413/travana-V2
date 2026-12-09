import { describe, expect, it } from "vitest";
import type { HeadlineResponse } from "../types";
import { buildProfitTiles, previousMonthName, weekTrend } from "./profit-tiles";

const THURSDAY = new Date("2026-12-10T10:00:00Z");

function headline(over: Partial<HeadlineResponse> = {}): HeadlineResponse {
  return {
    today: { profit: 412, bookings: 2, previousProfit: 262, previousBookings: 1 },
    week: { profit: 1286, bookings: 7, previousProfit: 1180, previousBookings: 6 },
    month: { profit: 2940, bookings: 16, previousProfit: 3351, previousBookings: 18 },
    avgPerBooking: { value: 183.75, previous: 181.22 },
    workingDaysLeft: 13,
    ...over,
  };
}

describe("buildProfitTiles", () => {
  it("builds labels, values, subs and trends like the reference", () => {
    const [today, week, month, avg] = buildProfitTiles(headline(), THURSDAY);
    expect(today).toMatchObject({ label: "Today's profit", value: "£412", sub: "From 2 bookings today" });
    expect(today.trend).toEqual({ direction: "up", text: "▲ £150 on last Thursday" });
    expect(week).toMatchObject({ label: "This week's profit", value: "£1,286", sub: "From 7 bookings, Mon to Thu" });
    expect(week.trend).toEqual({ direction: "up", text: "▲ 9% on last week" });
    expect(month).toMatchObject({ value: "£2,940", sub: "16 bookings so far" });
    expect(month.trend).toEqual({ direction: "down", text: "▼ £411 behind this point in November" });
    expect(avg).toMatchObject({ label: "Average profit per booking", value: "£183.75", sub: "This month, per booking made" });
    expect(avg.trend).toEqual({ direction: "up", text: "▲ £2.53 on November" });
  });

  it("uses singular booking and ahead wording", () => {
    const h = headline({
      today: { profit: 100, bookings: 1, previousProfit: 40, previousBookings: 1 },
      month: { profit: 500, bookings: 1, previousProfit: 100, previousBookings: 1 },
    });
    const tiles = buildProfitTiles(h, THURSDAY);
    expect(tiles[0].sub).toBe("From 1 booking today");
    expect(tiles[2].sub).toBe("1 booking so far");
    expect(tiles[2].trend?.text).toBe("▲ £400 ahead of this point in November");
  });

  it("shows a down trend for today and the week", () => {
    const h = headline({
      today: { profit: 100, bookings: 1, previousProfit: 250, previousBookings: 1 },
      week: { profit: 800, bookings: 3, previousProfit: 1000, previousBookings: 4 },
    });
    const tiles = buildProfitTiles(h, THURSDAY);
    expect(tiles[0].trend).toEqual({ direction: "down", text: "▼ £150 on last Thursday" });
    expect(tiles[1].trend).toEqual({ direction: "down", text: "▼ 20% on last week" });
  });

  it("shows no trend when previous is null or the change is zero", () => {
    const h = headline({
      today: { profit: 100, bookings: 1, previousProfit: null, previousBookings: null },
      week: { profit: 800, bookings: 3, previousProfit: 800, previousBookings: 3 },
      month: { profit: 500, bookings: 2, previousProfit: 500, previousBookings: 2 },
      avgPerBooking: { value: 250, previous: null },
    });
    for (const t of buildProfitTiles(h, THURSDAY)) expect(t.trend).toBeNull();
  });

  it("shows no trend when the avg difference is under a penny", () => {
    const tiles = buildProfitTiles(headline({ avgPerBooking: { value: 100, previous: 100.001 } }), THURSDAY);
    expect(tiles[3].trend).toBeNull();
  });
});

describe("weekTrend", () => {
  it("has no percentage when last week was zero", () => {
    expect(weekTrend(500, 0)).toBeNull();
  });
  it("is null when the change rounds to 0%", () => {
    expect(weekTrend(1001, 1000)).toBeNull();
  });
});

describe("previousMonthName", () => {
  it("wraps January to December", () => {
    expect(previousMonthName(new Date("2027-01-12T10:00:00Z"))).toBe("December");
    expect(previousMonthName(new Date("2026-12-10T10:00:00Z"))).toBe("November");
  });
});
