import { describe, expect, it } from "vitest";
import type { PortalChecklistStep } from "@shared/portal-booking-checklist";
import { DOCUMENTS_NOTE, buildChecklist, documentDetail, formatFileSize } from "./booking-paperwork";

describe("formatFileSize", () => {
  it("uses decimal units and keeps one decimal only for small megabyte counts", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(240_000)).toBe("240 KB");
    expect(formatFileSize(240_400)).toBe("240 KB");
    expect(formatFileSize(999_999)).toBe("1000 KB");
    expect(formatFileSize(1_400_000)).toBe("1.4 MB");
    expect(formatFileSize(12_600_000)).toBe("13 MB");
  });
  it("is blank when the size is not known", () => {
    for (const bad of [0, -5, Number.NaN, null, undefined]) expect(formatFileSize(bad)).toBe("");
  });
});

describe("documentDetail", () => {
  it("joins kind, category and size", () => {
    expect(documentDetail({ kind: "PDF", category: "Tickets", sizeBytes: 240_000 })).toBe("PDF · Tickets · 240 KB");
  });
  it("leaves out what is not known", () => {
    expect(documentDetail({ kind: "PDF", category: null, sizeBytes: 240_000 })).toBe("PDF · 240 KB");
    expect(documentDetail({ kind: "Image", category: "Passport", sizeBytes: 0 })).toBe("Image · Passport");
    expect(documentDetail({ kind: "", category: null, sizeBytes: 0 })).toBe("");
  });
});

describe("the empty-state note", () => {
  it("only says what the page does, because no message is sent", () => {
    expect(DOCUMENTS_NOTE).toBe("Your tickets and documents will show here when they are ready.");
    expect(DOCUMENTS_NOTE).not.toMatch(/let you know/i);
  });
});

type Key = PortalChecklistStep["key"];
const KEYS: Key[] = ["passportInfo", "ticketsInHouse", "checkIn", "ticketsPickUp", "completed"];

const all = (patch: Partial<Record<Key, Partial<PortalChecklistStep>>> = {}): PortalChecklistStep[] =>
  KEYS.map((key) => ({ key, done: false, ...patch[key] }));
const row = (steps: PortalChecklistStep[], key: Key) => buildChecklist(steps).find((r) => r.key === key);

describe("buildChecklist", () => {
  it("shows all five rows in order with Roman numerals", () => {
    expect(buildChecklist(all()).map((r) => [r.numeral, r.label, r.key])).toEqual([
      ["I", "Passport details", "passportInfo"],
      ["II", "Tickets", "ticketsInHouse"],
      ["III", "Check in", "checkIn"],
      ["IV", "Tickets collected", "ticketsPickUp"],
      ["V", "Ready to travel", "completed"],
    ]);
  });

  it("puts the rows in the fixed order even when the server sends them shuffled", () => {
    expect(buildChecklist([...all()].reverse()).map((r) => r.key)).toEqual(KEYS);
  });

  it("gives no rows while the answer has not arrived", () => {
    expect(buildChecklist(null)).toEqual([]);
  });

  it("passport details: done or N of M ready", () => {
    expect(row(all({ passportInfo: { done: true, passengersReady: 3, passengersTotal: 3 } }), "passportInfo")).toMatchObject({ note: "We have them for everyone", done: true, status: "✓ Done" });
    expect(row(all({ passportInfo: { done: false, passengersReady: 1, passengersTotal: 3 } }), "passportInfo")).toMatchObject({ note: "1 of 3 ready. Add the rest above", done: false, status: "To do" });
  });

  it("tickets: visible files, none visible, or not here yet", () => {
    expect(row(all({ ticketsInHouse: { done: true, visibleFiles: 2 } }), "ticketsInHouse")?.note).toBe("Ready to download above");
    expect(row(all({ ticketsInHouse: { done: true, visibleFiles: 0 } }), "ticketsInHouse")?.note).toBe("We have your tickets");
    expect(row(all({ ticketsInHouse: { done: true } }), "ticketsInHouse")?.note).toBe("We have your tickets");
    expect(row(all(), "ticketsInHouse")).toMatchObject({ note: "Not here yet. They will show on this page when they are ready", done: false });
  });

  it("check in: boarding passes visible, checked in by the agency, or not done", () => {
    expect(row(all({ checkIn: { done: true, visibleFiles: 4 } }), "checkIn")?.note).toBe("Boarding passes are ready to download above");
    expect(row(all({ checkIn: { done: true, visibleFiles: 0 } }), "checkIn")?.note).toBe("You're checked in");
    expect(row(all(), "checkIn")).toMatchObject({ note: "Not done yet", done: false });
  });

  it("tickets collected: each method, done without one, or not yet", () => {
    expect(row(all({ ticketsPickUp: { done: true, pickUpMethod: "in_shop" } }), "ticketsPickUp")?.note).toBe("Collected in shop");
    expect(row(all({ ticketsPickUp: { done: true, pickUpMethod: "emailed" } }), "ticketsPickUp")?.note).toBe("Emailed to you");
    expect(row(all({ ticketsPickUp: { done: true, pickUpMethod: "posted" } }), "ticketsPickUp")?.note).toBe("Posted to you");
    expect(row(all({ ticketsPickUp: { done: true, pickUpMethod: null } }), "ticketsPickUp")?.note).toBe("Done");
    expect(row(all(), "ticketsPickUp")).toMatchObject({ note: "Not yet", done: false, status: "To do" });
  });

  it("ready to travel: everything ready, or still getting things ready", () => {
    expect(row(all({ completed: { done: true } }), "completed")).toMatchObject({ note: "Everything is ready", done: true, status: "✓ Done" });
    expect(row(all(), "completed")).toMatchObject({ note: "We're still getting things ready", done: false });
  });

  it("leaves out a step the server did not send and renumbers", () => {
    expect(buildChecklist(all().filter((s) => s.key !== "checkIn")).map((r) => [r.numeral, r.label])).toEqual([
      ["I", "Passport details"],
      ["II", "Tickets"],
      ["III", "Tickets collected"],
      ["IV", "Ready to travel"],
    ]);
  });
});
