import { describe, expect, it } from "vitest";
import type { BookingPassengerChip, ChecklistStep } from "@shared/booking-checklist";
import {
  STATUS_LABEL,
  STATUS_PILL_CLASS,
  STEP_CAPTION,
  bannerText,
  bookingDatesText,
  bookingHeaderLine,
  bookingKicker,
  canSavePick,
  checkUploadFiles,
  chipLabel,
  daysToGoText,
  fileMeta,
  formatBytes,
  headCountLine,
  historyWhen,
  initialPick,
  moneyText,
  pickUpLabel,
  progressText,
  sectionState,
  shortDate,
  stepButtons,
  stepDotState,
  stepStateText,
  togglePick,
  visibilityText,
} from "./booking-checklist-view";

const NOW = new Date("2026-12-09T12:00:00Z");

const step = (patch: Partial<ChecklistStep> & Pick<ChecklistStep, "key">): ChecklistStep => ({ label: "x", done: false, source: null, isNext: false, sub: "", actions: [], ...patch });

describe("bookingKicker", () => {
  it("joins the operator in capitals and the reference", () => {
    expect(bookingKicker({ operatorName: "Jet2holidays", reference: "J2H-77310" })).toBe("JET2HOLIDAYS · J2H-77310");
  });
  it("copes with either part missing", () => {
    expect(bookingKicker({ operatorName: null, reference: "HEN4821" })).toBe("HEN4821");
    expect(bookingKicker({ operatorName: "TUI", reference: "" })).toBe("TUI");
    expect(bookingKicker({ operatorName: "  ", reference: "" })).toBe("");
  });
});

describe("bookingDatesText", () => {
  it("shows both dates with the year once", () => {
    expect(bookingDatesText("2027-02-05", "2027-02-12")).toBe("Fri 5 Feb to Fri 12 Feb 2027");
  });
  it("shows both years when the trip crosses new year", () => {
    expect(bookingDatesText("2027-12-30", "2028-01-06")).toBe("Thu 30 Dec 2027 to Thu 6 Jan 2028");
  });
  it("shows one date when there are zero nights (return equals travel)", () => {
    expect(bookingDatesText("2027-02-05", "2027-02-05")).toBe("Fri 5 Feb 2027");
  });
  it("shows one date when there is no return date", () => {
    expect(bookingDatesText("2027-02-05", null)).toBe("Fri 5 Feb 2027");
  });
});

describe("moneyText", () => {
  it("says Paid, or the balance due date, and never a pound amount", () => {
    expect(moneyText({ state: "paid" })).toBe("Paid");
    expect(moneyText({ state: "balanceDue", date: "2027-02-12", dueNow: false, noPrice: false })).toBe("Balance due 12 Feb");
    expect(moneyText({ state: "balanceDue", date: "2027-02-12", dueNow: true, noPrice: false })).not.toContain("£");
    expect(moneyText({ state: "balanceDue", date: "bad", dueNow: false, noPrice: false })).toBe("Balance due");
    expect(moneyText({ state: "balanceDue", date: "2027-02-12", dueNow: true, noPrice: true })).toBe("No price set");
  });
});

describe("daysToGoText", () => {
  it("is blank when the departure is today or past", () => {
    expect(daysToGoText(null)).toBe("");
    expect(daysToGoText(0)).toBe("");
  });
  it("words one and many days", () => {
    expect(daysToGoText(1)).toBe("1 day to go");
    expect(daysToGoText(59)).toBe("59 days to go");
  });
});

describe("bookingHeaderLine", () => {
  const base = { travelDate: "2027-02-05", returnDate: "2027-02-12", passengerCount: 4, money: { state: "paid" } as const, daysToGo: 58 };
  it("joins dates, passengers, Paid and days to go", () => {
    expect(bookingHeaderLine(base)).toBe("Fri 5 Feb to Fri 12 Feb 2027 · 4 passengers · Paid · 58 days to go");
  });
  it("shows Balance due with the date and leaves days out once departed", () => {
    expect(bookingHeaderLine({ ...base, passengerCount: 1, money: { state: "balanceDue", date: "2027-02-12", dueNow: false, noPrice: false }, daysToGo: null })).toBe(
      "Fri 5 Feb to Fri 12 Feb 2027 · 1 passenger · Balance due 12 Feb",
    );
  });
  it("never contains a pound sign", () => {
    expect(bookingHeaderLine(base)).not.toContain("£");
  });
});

describe("status pill", () => {
  it("has a label and colours for every status", () => {
    expect(STATUS_LABEL).toEqual({ completed: "Completed", ready: "Ready to travel", travelled: "Travelled", upcoming: "Upcoming" });
    expect(STATUS_PILL_CLASS.upcoming).toContain("#FEF3C7");
    expect(STATUS_PILL_CLASS.travelled).toContain("#F1F4F8");
    expect(STATUS_PILL_CLASS.completed).toContain("#D1FAE5");
    expect(STATUS_PILL_CLASS.ready).toContain("#D1FAE5");
  });
  it("counts progress out of five", () => {
    expect(progressText(0)).toBe("0 of 5");
    expect(progressText(3)).toBe("3 of 5");
  });
});

describe("step dots", () => {
  it("is done, current (the next step) or to do", () => {
    expect(stepDotState({ done: true, isNext: false })).toBe("done");
    expect(stepDotState({ done: false, isNext: true })).toBe("current");
    expect(stepDotState({ done: false, isNext: false })).toBe("todo");
    expect([stepStateText("done"), stepStateText("current"), stepStateText("todo")]).toEqual([": done", ": next step", ": not done yet"]);
  });
  it("uses the one caption that only claims what really happens", () => {
    expect(STEP_CAPTION).toBe("Updates Customer Hub, Departures");
    expect(STEP_CAPTION.toLowerCase()).not.toContain("message");
  });
});

describe("stepButtons", () => {
  it("turns each action into its button", () => {
    expect(stepButtons(step({ key: "passportInfo", actions: [{ type: "goToDetails" }] }), false)).toMatchObject([{ id: "goToDetails", label: "Add details", goToDetails: true, body: null }]);
    expect(stepButtons(step({ key: "checkIn", actions: [{ type: "markCheckedIn" }] }), false)).toMatchObject([{ id: "markCheckedIn", label: "Mark checked in", primary: true, body: { action: "markCheckedIn" } }]);
    expect(stepButtons(step({ key: "checkIn", actions: [{ type: "undoCheckIn" }] }), false)).toMatchObject([{ label: "Undo", primary: false, body: { action: "undoCheckIn" } }]);
    expect(stepButtons(step({ key: "ticketsPickUp", actions: [{ type: "undoPickUp" }] }), false)[0].body).toEqual({ action: "undoPickUp" });
    expect(stepButtons(step({ key: "completed", actions: [{ type: "reopen" }] }), false)[0]).toMatchObject({ label: "Reopen", body: { action: "reopen" } });
    expect(stepButtons(step({ key: "ticketsInHouse", actions: [{ type: "undoManual", step: "ticketsInHouse" }] }), false)[0].body).toEqual({ action: "undoManual", step: "ticketsInHouse" });
  });
  it("renders the pick-up as three buttons, In shop first and primary", () => {
    const b = stepButtons(step({ key: "ticketsPickUp", actions: [{ type: "setPickUp" }] }), false);
    expect(b.map((x) => [x.label, x.primary, x.body])).toEqual([
      ["In shop", true, { action: "setPickUp", method: "in_shop" }],
      ["Emailed", false, { action: "setPickUp", method: "emailed" }],
      ["Posted", false, { action: "setPickUp", method: "posted" }],
    ]);
    expect(b.map((x) => x.id)).toEqual(["setPickUp-in_shop", "setPickUp-emailed", "setPickUp-posted"]);
  });
  it("keeps a disabled Mark completed disabled", () => {
    expect(stepButtons(step({ key: "completed", actions: [{ type: "complete", disabled: true }] }), false)[0]).toMatchObject({ label: "Mark completed", disabled: true });
    expect(stepButtons(step({ key: "completed", actions: [{ type: "complete", disabled: false }] }), false)[0].disabled).toBe(false);
  });
  it("gives no buttons at all when read-only", () => {
    expect(stepButtons(step({ key: "ticketsPickUp", actions: [{ type: "setPickUp" }, { type: "goToDetails" }] }), true)).toEqual([]);
  });
});

describe("pickUpLabel", () => {
  it("words each method, and the one without a method", () => {
    expect([pickUpLabel("in_shop"), pickUpLabel("emailed"), pickUpLabel("posted")]).toEqual(["Collected in shop", "Emailed to client", "Posted to client"]);
    expect(pickUpLabel(null)).toBe("Marked done, method not recorded");
  });
});

describe("sectionState", () => {
  it("reads Uploaded or Not uploaded yet for the one-file sections", () => {
    expect(sectionState({ section: "tickets", needed: 1, files: [] })).toEqual({ text: "Not uploaded yet", complete: false });
    expect(sectionState({ section: "confirmation", needed: 1, files: [{}] })).toEqual({ text: "Uploaded", complete: true });
    expect(sectionState({ section: "vouchers", needed: 1, files: [{}, {}] })).toEqual({ text: "Uploaded", complete: true });
  });
  it("counts boarding passes against the passengers", () => {
    expect(sectionState({ section: "boarding", needed: 4, files: [{}, {}] })).toEqual({ text: "2 of 4 passengers", complete: false });
    expect(sectionState({ section: "boarding", needed: 4, files: [{}, {}, {}, {}] })).toEqual({ text: "4 of 4, all in", complete: true });
    expect(sectionState({ section: "boarding", needed: 2, files: [] })).toEqual({ text: "0 of 2 passengers", complete: false });
  });
  it("counts the files in Other documents", () => {
    expect(sectionState({ section: "other", needed: 0, files: [{}] })).toEqual({ text: "1 file", complete: false });
    expect(sectionState({ section: "other", needed: 0, files: [{}, {}, {}] })).toEqual({ text: "3 files", complete: false });
  });
});

describe("file meta", () => {
  it("formats sizes in decimal units", () => {
    expect([formatBytes(0), formatBytes(512), formatBytes(248_000), formatBytes(1_400_000), formatBytes(12_600_000)]).toEqual(["", "512 B", "248 KB", "1.4 MB", "13 MB"]);
  });
  it("shows the day without a year this year, and with it otherwise", () => {
    expect(shortDate("2026-11-02T10:00:00Z", NOW)).toBe("2 Nov");
    expect(shortDate("2025-11-02T10:00:00Z", NOW)).toBe("2 Nov 2025");
    expect(shortDate("nonsense", NOW)).toBe("");
  });
  it("joins size and date, leaving out what is unknown", () => {
    expect(fileMeta({ sizeBytes: 248_000, uploadedAt: "2026-11-02T10:00:00Z" }, NOW)).toBe("248 KB · 2 Nov");
    expect(fileMeta({ sizeBytes: 0, uploadedAt: "2026-11-02T10:00:00Z" }, NOW)).toBe("2 Nov");
  });
  it("words the visibility switch", () => {
    expect(visibilityText(true)).toBe("Client sees");
    expect(visibilityText(false)).toBe("Team only");
  });
});

describe("historyWhen / bannerText", () => {
  it("says Just now for the last few minutes, else the date", () => {
    expect(historyWhen("2026-12-09T11:58:00Z", NOW)).toBe("Just now");
    expect(historyWhen("2026-11-03T09:00:00Z", NOW)).toBe("3 Nov");
  });
  it("joins notices and says nothing for none", () => {
    expect(bannerText(["Lanzarote: checked in.", "Tenerife: tickets in house."])).toBe("Lanzarote: checked in. Tenerife: tickets in house.");
    expect(bannerText([])).toBeNull();
    expect(bannerText(["  "])).toBeNull();
  });
});

describe("checkUploadFiles", () => {
  const ok = { name: "tickets.pdf", size: 1000, type: "application/pdf" };
  it("accepts PDFs and pictures", () => {
    expect(checkUploadFiles([ok, { name: "pass.JPG", size: 5000, type: "image/jpeg" }])).toBeNull();
  });
  it("accepts by extension when the browser gives no type", () => {
    expect(checkUploadFiles([{ name: "a.pdf", size: 10, type: "" }])).toBeNull();
  });
  it("names a file of the wrong type", () => {
    expect(checkUploadFiles([ok, { name: "notes.docx", size: 10, type: "application/msword" }])).toContain("notes.docx");
  });
  it("names a file over 10 MB and an empty one", () => {
    expect(checkUploadFiles([{ ...ok, name: "big.pdf", size: 11 * 1024 * 1024 }])).toBe('"big.pdf" is larger than 10 MB.');
    expect(checkUploadFiles([{ ...ok, name: "empty.pdf", size: 0 }])).toBe('"empty.pdf" is empty.');
  });
  it("refuses more than ten files at once", () => {
    expect(checkUploadFiles(Array.from({ length: 11 }, () => ok))).toContain("up to 10");
  });
});

describe("passenger chips and the picker", () => {
  const chip = (patch: Partial<BookingPassengerChip>): BookingPassengerChip => ({ id: "a", isLead: false, name: "Ella Henderson", onBooking: true, ready: true, flag: null, gaps: [], ...patch });

  it("flags a chip that is not ready", () => {
    expect(chipLabel(chip({}))).toBe("Ella Henderson");
    expect(chipLabel(chip({ ready: false, flag: "missing" }))).toBe("Ella Henderson · passport missing");
    expect(chipLabel(chip({ ready: false, flag: "check" }))).toBe("Ella Henderson · check passport");
  });
  it("starts the picker from who is travelling", () => {
    expect(initialPick([chip({ id: "lead" }), chip({ id: "b", onBooking: false }), chip({ id: "c" })])).toEqual(["lead", "c"]);
  });
  it("toggles a passenger on and off without changing the list given", () => {
    const before = ["a", "b"];
    expect(togglePick(before, "c")).toEqual(["a", "b", "c"]);
    expect(togglePick(before, "a")).toEqual(["b"]);
    expect(before).toEqual(["a", "b"]);
  });
  it("needs at least one traveller to save", () => {
    expect(canSavePick([])).toBe(false);
    expect(canSavePick(["lead"])).toBe(true);
  });
});

describe("headCountLine", () => {
  it("warns when the head count and the people differ", () => {
    expect(headCountLine(4, 2)).toBe("This booking is for 4 travellers; 2 selected.");
    expect(headCountLine(1, 3)).toBe("This booking is for 1 traveller; 3 selected.");
  });
  it("is silent when they match, or when no party size is recorded", () => {
    expect(headCountLine(3, 3)).toBeNull();
    expect(headCountLine(0, 2)).toBeNull();
  });
});
