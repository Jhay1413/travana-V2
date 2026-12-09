import { describe, expect, it } from "vitest";
import { buildHero } from "./hero";
import { overview } from "./test-data";

describe("buildHero", () => {
  it("builds the four boxes", () => {
    const h = buildHero(overview());
    expect(h.next).toEqual({
      label: "Next month, January",
      value: "£6,420",
      pill: { text: "▲ 21% on January last year", tone: "up" },
      sub: "34 bookings departing 26 Feb to 28 Mar",
    });
    expect(h.stats[0]).toMatchObject({ label: "Expected this month, December", value: "£5,180", sub: "£3,960 in so far · £1,220 to come" });
    expect(h.stats[1]).toMatchObject({ value: "£85,740", sub: "▲ 17% on last year (£73,300)" });
    expect(h.stats[2]).toMatchObject({ label: "Biggest month ahead", value: "£12,950", sub: "Paid in May" });
  });
  it("uses a red pill when down and hides it without a last-year figure", () => {
    const down = buildHero(overview({ nextMonth: { ...overview().nextMonth, commission: 4000 } }));
    expect(down.next.pill).toEqual({ text: "▼ 25% on January last year", tone: "down" });
    expect(buildHero(overview({ nextMonth: { ...overview().nextMonth, lastYearCommission: null } })).next.pill).toBeNull();
    expect(buildHero(overview({ nextMonth: { ...overview().nextMonth, lastYearCommission: 0 } })).next.pill).toBeNull();
  });
  it("handles a zero-data org", () => {
    const h = buildHero(
      overview({
        nextMonth: { month: "2027-01", commission: 0, bookings: 1, lastYearCommission: null, travelFrom: "2027-02-26", travelTo: "2027-03-28" },
        currentMonth: { month: "2026-12", commission: 0, inSoFar: 0, toCome: 0, bookings: 0 },
        next12: { commission: 0, lastYearCommission: null, bookings: 0 },
        biggestMonth: null,
      }),
    );
    expect(h.next.value).toBe("£0");
    expect(h.next.sub).toBe("1 booking departing 26 Feb to 28 Mar");
    expect(h.stats[1].sub).toBe("No figure for last year");
    expect(h.stats[2]).toMatchObject({ value: "£0", sub: "No commission booked yet" });
  });
});
