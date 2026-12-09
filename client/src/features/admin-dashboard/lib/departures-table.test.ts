import { describe, expect, it } from "vitest";
import { makeRow } from "@/features/departures/lib/fixtures";
import { DEPARTURE_ROW_CAP, buildDepartureTable, departuresSubtitle, firstOutstanding, mapDepartureRow, tripText } from "./departures-table";

const done = { fullyPaid: true, passportInfo: true, ticketsInHouse: true };

describe("tripText", () => {
  it("joins destination, nights and travellers", () => {
    expect(tripText({ destination: "Lapland", nights: 3, travellers: 4 })).toBe("Lapland · 3 nights · 4 travellers");
    expect(tripText({ destination: "Rome", nights: 1, travellers: 1 })).toBe("Rome · 1 night · 1 traveller");
  });
  it("skips missing parts", () => {
    expect(tripText({ destination: null, nights: 7, travellers: 2 })).toBe("7 nights · 2 travellers");
    expect(tripText({ destination: "Dubai", nights: null, travellers: 0 })).toBe("Dubai");
    expect(tripText({ destination: null, nights: null, travellers: 0 })).toBe("");
  });
});

describe("firstOutstanding", () => {
  it("prioritises paid, then passports, then tickets", () => {
    expect(firstOutstanding({ fullyPaid: false, passportInfo: false, ticketsInHouse: false })).toBe("paid");
    expect(firstOutstanding({ fullyPaid: true, passportInfo: false, ticketsInHouse: false })).toBe("passports");
    expect(firstOutstanding({ fullyPaid: true, passportInfo: true, ticketsInHouse: false })).toBe("tickets");
    expect(firstOutstanding(done)).toBeNull();
  });
});

describe("mapDepartureRow", () => {
  it("maps a row needing a balance chase", () => {
    const m = mapDepartureRow(makeRow({ bookingId: "b9", clientId: "c9", clientName: "Sam Mills", travelDate: "2026-12-14", destination: "Tenerife", nights: 7, travellers: 4, checks: { ...done, fullyPaid: false } }));
    expect(m).toMatchObject({
      day: "Mon",
      date: "14 Dec",
      who: "Sam Mills",
      trip: "Tenerife · 7 nights · 4 travellers",
      paid: false,
      tickets: true,
      passports: true,
      actionLabel: "Chase balance",
      href: "/clients/c9?holiday=booking:b9",
    });
  });

  it("has no action when everything is done", () => {
    const m = mapDepartureRow(makeRow({ checks: done }));
    expect(m.actionLabel).toBeNull();
    expect(m.firstOutstanding).toBeNull();
  });

  it("labels passports and tickets actions", () => {
    expect(mapDepartureRow(makeRow({ checks: { ...done, passportInfo: false } })).actionLabel).toBe("Request passport");
    expect(mapDepartureRow(makeRow({ checks: { ...done, ticketsInHouse: false } })).actionLabel).toBe("Chase operator");
  });
});

describe("buildDepartureTable", () => {
  const mk = (i: number, checks = done) => makeRow({ bookingId: `b${i}`, travelDate: `2026-12-${String(10 + i).padStart(2, "0")}`, checks });

  it("counts trips that need something and words the subtitle", () => {
    const rows = [mk(1), mk(2, { ...done, fullyPaid: false }), mk(3, { ...done, ticketsInHouse: false })];
    expect(departuresSubtitle(rows)).toBe("Closest to departure · 3 trips · 2 need something");
    expect(departuresSubtitle([mk(1, { ...done, fullyPaid: false })])).toBe("Closest to departure · 1 trip · 1 needs something");
  });

  it("sorts soonest first and keeps only the six nearest", () => {
    const rows = Array.from({ length: 11 }, (_, i) => mk(11 - i));
    const m = buildDepartureTable(rows);
    expect(DEPARTURE_ROW_CAP).toBe(6);
    expect(m.rows.map((r) => r.bookingId)).toEqual(["b1", "b2", "b3", "b4", "b5", "b6"]);
    expect(buildDepartureTable([]).rows).toEqual([]);
  });

  it("keeps the server order for departures on the same day and counts needs over the six shown only", () => {
    const sameDay = (id: string, checks = done) => makeRow({ bookingId: id, travelDate: "2026-12-12", checks });
    const rows = [sameDay("a"), sameDay("b"), sameDay("c"), sameDay("d"), sameDay("e"), sameDay("f"), sameDay("g", { ...done, fullyPaid: false })];
    const m = buildDepartureTable(rows);
    expect(m.rows.map((r) => r.bookingId)).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(m.subtitle).toBe("Closest to departure · 6 trips · 0 need something");
  });
});
