import { describe, it, expect } from "vitest";
import { TRIP_EXPORT_COLUMNS, type TripRow } from "@shared/trip-explorer/trip-explorer.contract";
import { buildTripCsv, marginPercent, TRIP_CSV_HEADERS } from "./trip-explorer.csv";

const row = (over: Partial<TripRow> = {}): TripRow => ({
  id: "booking:1", kind: "booking", entityId: "1", transactionId: "t1", clientId: "c1", clientName: "Ann Smith", title: "Spain trip",
  reference: "HAY-1234567", destination: "Spain", status: "booking:BOOKED", travelDate: "2027-02-10", nights: 7, adults: 2, children: 1,
  infants: 0, guests: 3, price: 2000, profit: 250, createdAt: "2026-12-11T10:00:00.000Z", agentId: "u1", agentName: "Sam", source: "WHATSAPP", ...over,
});
const lines = (csv: string) => csv.slice(1).split("\r\n");

describe("buildTripCsv", () => {
  it("has a BOM, CRLF line ends, a header row and one row per trip", () => {
    const csv = buildTripCsv([row()], TRIP_EXPORT_COLUMNS);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    const l = lines(csv);
    expect(l[0]).toBe(TRIP_EXPORT_COLUMNS.map((c) => TRIP_CSV_HEADERS[c]).join(","));
    expect(l[1]).toBe("Ann Smith,HAY-1234567 · Spain trip,Booked,2027-02-10,3,2000.00,250.00,2026-12-11,Booking,Sam,WhatsApp,12.5");
  });

  it("writes only the requested columns, in the contract order", () => {
    const l = lines(buildTripCsv([row()], ["price", "client"]));
    expect(l[0]).toBe("Client,Price");
    expect(l[1]).toBe("Ann Smith,2000.00");
  });

  it("leaves blanks for missing values and margin when price is not above zero", () => {
    const l = lines(buildTripCsv([row({ kind: "enquiry", reference: null, price: null, profit: null, travelDate: null, agentName: null, source: null, status: "enquiry:NEW_LEAD" })], TRIP_EXPORT_COLUMNS));
    expect(l[1]).toBe("Ann Smith,Spain trip,New,,3,,,2026-12-11,Enquiry,,,");
    expect(marginPercent(0, 10)).toBeNull();
    expect(marginPercent(100, null)).toBeNull();
    expect(marginPercent(100, -10)).toBe(-10);
  });

  it("uses the London day for Created", () => {
    const l = lines(buildTripCsv([row({ createdAt: "2026-07-14T23:30:00.000Z" })], ["created"]));
    expect(l[1]).toBe("2026-07-15");
  });

  it("quotes cells with commas, quotes and line breaks", () => {
    const l = buildTripCsv([row({ clientName: 'Smith, "Ann"', title: "a\nb", reference: null })], ["client", "title"]);
    expect(l).toContain('"Smith, ""Ann"""');
    expect(l).toContain('"a\nb"');
  });

  it("guards against spreadsheet formulas in every text cell", () => {
    const l = lines(buildTripCsv([row({ clientName: "=HYPERLINK(\"http://x\")", title: "@SUM(1)", reference: null, agentName: "+cmd|' /C calc'!A0" })], ["client", "title", "agent"]));
    expect(l[1]).toBe("\"'=HYPERLINK(\"\"http://x\"\")\",'@SUM(1),'+cmd|' /C calc'!A0");
  });

  it("keeps a negative profit a plain number", () => {
    const l = lines(buildTripCsv([row({ profit: -40 })], ["profit", "margin"]));
    expect(l[1]).toBe("-40.00,-2.0");
  });

  it("is just the header when there are no rows", () => {
    expect(buildTripCsv([], ["client"])).toBe("﻿Client\r\n");
  });
});
