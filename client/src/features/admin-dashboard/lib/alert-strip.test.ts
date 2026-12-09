import { describe, expect, it } from "vitest";
import type { DepartureSummary } from "@/features/departures";
import { buildAlertStrip, missingBreakdownText } from "./alert-strip";

function summary(over: Partial<DepartureSummary> = {}): DepartureSummary {
  return {
    days: 14,
    upcoming: 6,
    notCompleted: 4,
    passportMissing: 1,
    leavingSoonNotCompleted: 1,
    notPaid: 1,
    notPaidSoon: 1,
    travellers: 16,
    missingBeforeTravel: 3,
    missingBreakdown: { notPaid: 1, ticketsNotIn: 1, passportMissing: 1 },
    balancesDueByDeparture: { within7Days: 2, days8to14: 1, laterThisMonth: 3, afterThisMonth: 5, total: 11 },
    ...over,
  };
}

describe("buildAlertStrip", () => {
  it("builds the four tiles with counts and links", () => {
    const [a, b, c, d] = buildAlertStrip(summary());
    expect(a).toMatchObject({ label: "Not paid, leaving in 7 days", value: "2 bookings", sub: "Balance due, not marked fully paid", href: "/agency/departures/balances", dot: "amber" });
    expect(b).toMatchObject({ label: "Balance due, not paid", value: "11 bookings", sub: "Past their final balance date", href: "/agency/departures/balances", dot: "red" });
    expect(c).toMatchObject({ label: "Departing in 14 days", value: "6 trips", sub: "16 travellers", href: "/agency/departures", dot: "blue" });
    expect(d).toMatchObject({ label: "Missing before travel", value: "3 items", sub: "1 passport, 1 ticket set, 1 balance", href: "/agency/departures", dot: "purple" });
  });

  it("uses singular forms", () => {
    const tiles = buildAlertStrip(
      summary({ upcoming: 1, travellers: 1, missingBeforeTravel: 1, missingBreakdown: { notPaid: 0, ticketsNotIn: 1, passportMissing: 0 }, balancesDueByDeparture: { within7Days: 1, days8to14: 0, laterThisMonth: 0, afterThisMonth: 0, total: 1 } }),
    );
    expect(tiles.map((t) => t.value)).toEqual(["1 booking", "1 booking", "1 trip", "1 item"]);
    expect(tiles[2].sub).toBe("1 traveller");
    expect(tiles[3].sub).toBe("1 ticket set");
  });

  it("says nothing is missing at zero", () => {
    const tiles = buildAlertStrip(summary({ missingBeforeTravel: 0, missingBreakdown: { notPaid: 0, ticketsNotIn: 0, passportMissing: 0 } }));
    expect(tiles[3].value).toBe("0 items");
    expect(tiles[3].sub).toBe("Nothing missing");
  });
});

describe("missingBreakdownText", () => {
  it("skips zero parts and pluralises", () => {
    expect(missingBreakdownText({ notPaid: 2, ticketsNotIn: 0, passportMissing: 3 })).toBe("3 passports, 2 balances");
  });
});

describe("balance tiles come from the due set (same source as the Balances card)", () => {
  it("both tiles equal the card's figures, whatever the old all-unpaid total would have said", () => {
    const due = { within7Days: 3, days8to14: 0, laterThisMonth: 0, afterThisMonth: 2, total: 5 };
    const [a, b] = buildAlertStrip(summary({ balancesDueByDeparture: due }));
    expect(a.value).toBe("3 bookings");
    expect(b.value).toBe("5 bookings");
  });
  it("an empty due set reads zero", () => {
    const zero = { within7Days: 0, days8to14: 0, laterThisMonth: 0, afterThisMonth: 0, total: 0 };
    const [a, b] = buildAlertStrip(summary({ balancesDueByDeparture: zero }));
    expect([a.value, b.value]).toEqual(["0 bookings", "0 bookings"]);
  });
});
