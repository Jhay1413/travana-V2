import { describe, it, expect } from "vitest";
import {
  DEFAULT_STATE,
  applyDepartureCheck,
  applyStepAction,
  applySync,
  buildCard,
  buildDocuments,
  buildSteps,
  daysToGo,
  deriveConditions,
  diffState,
  fileDeletedHistory,
  filesUploadedHistory,
  moneyLine,
  orderCards,
  passengersChangedHistory,
  passportSavedHistory,
  resolveOnBooking,
  returnDateOf,
  statusOf,
  stepHistory,
  syncChanges,
  visibilityHistory,
} from "./booking-checklist.math";
import type { BookingFacts, BookingFileFact, ChecksState, Conditions, PassengerFact } from "./booking-checklist.types";

const NOW = new Date("2026-12-09T10:00:00Z");
const PICK = { method: null, by: "u1", byName: "Sam", at: NOW } as const;
const NONE: Conditions = { passportInfo: false, ticketsInHouse: false, checkIn: false };
const ALL: Conditions = { passportInfo: true, ticketsInHouse: true, checkIn: true };
const state = (over: Partial<ChecksState> = {}): ChecksState => ({ ...DEFAULT_STATE, ...over });

function pax(id: string, over: Partial<PassengerFact> = {}): PassengerFact {
  return {
    id, isLead: id === "lead", name: id, dateOfBirth: "1985-01-01", passportNumber: "123456789",
    passportExpiry: "2032-01-01", passportNonUk: false, nationality: "British", ...over,
  };
}

describe("returnDateOf", () => {
  it("adds the nights to the travel date", () => {
    expect(returnDateOf("2027-08-01", 7)).toBe("2027-08-08");
    expect(returnDateOf("2027-02-26", 3)).toBe("2027-03-01");
  });
  it("zero, missing or negative nights give the travel date itself", () => {
    expect(returnDateOf("2027-08-01", 0)).toBe("2027-08-01");
    expect(returnDateOf("2027-08-01", null)).toBe("2027-08-01");
    expect(returnDateOf("2027-08-01", -2)).toBe("2027-08-01");
  });
});

describe("resolveOnBooking", () => {
  const all = [pax("lead"), pax("p1"), pax("p2")];
  it("no list = everyone saved (a passenger added later joins automatically)", () => {
    expect(resolveOnBooking(all, [])).toEqual({ onBooking: all, explicit: false });
  });
  it("an explicit list keeps only those passengers", () => {
    const r = resolveOnBooking(all, ["p2"]);
    expect(r.onBooking.map((p) => p.id)).toEqual(["p2"]);
    expect(r.explicit).toBe(true);
  });
  it("lead only", () => {
    expect(resolveOnBooking(all, ["lead"]).onBooking.map((p) => p.id)).toEqual(["lead"]);
  });
  it("a list whose passengers were all deleted falls back to everyone", () => {
    expect(resolveOnBooking(all, ["gone"])).toEqual({ onBooking: all, explicit: false });
  });
});

describe("deriveConditions", () => {
  const base = { returnDate: "2027-08-08", ticketFiles: 0, boardingFiles: 0 };
  it("passport info needs every passenger on the booking ready", () => {
    expect(deriveConditions({ ...base, onBooking: [pax("lead"), pax("p1")] }).passportInfo).toBe(true);
    expect(deriveConditions({ ...base, onBooking: [pax("lead"), pax("p1", { nationality: null })] }).passportInfo).toBe(false);
  });
  it("only the passengers ON the booking count (explicit list)", () => {
    expect(deriveConditions({ ...base, onBooking: [pax("lead")] }).passportInfo).toBe(true);
  });
  it("a passport that expires on the return date is not ready; zero nights uses the travel date", () => {
    const p = pax("lead", { passportExpiry: "2027-08-08" });
    expect(deriveConditions({ ...base, onBooking: [p] }).passportInfo).toBe(false);
    expect(deriveConditions({ ...base, returnDate: returnDateOf("2027-08-01", 0), onBooking: [p] }).passportInfo).toBe(true);
  });
  it("lead without a date of birth is not ready", () => {
    expect(deriveConditions({ ...base, onBooking: [pax("lead", { dateOfBirth: null })] }).passportInfo).toBe(false);
  });
  it("tickets in house needs one ticket file; visibility is irrelevant", () => {
    expect(deriveConditions({ ...base, onBooking: [pax("lead")], ticketFiles: 0 }).ticketsInHouse).toBe(false);
    expect(deriveConditions({ ...base, onBooking: [pax("lead")], ticketFiles: 1 }).ticketsInHouse).toBe(true);
  });
  it("check in needs as many boarding passes as passengers", () => {
    const onBooking = [pax("lead"), pax("p1"), pax("p2")];
    expect(deriveConditions({ ...base, onBooking, boardingFiles: 2 }).checkIn).toBe(false);
    expect(deriveConditions({ ...base, onBooking, boardingFiles: 3 }).checkIn).toBe(true);
    expect(deriveConditions({ ...base, onBooking, boardingFiles: 5 }).checkIn).toBe(true);
    expect(deriveConditions({ ...base, onBooking, boardingFiles: 0 }).checkIn).toBe(false);
  });
});

describe("applySync (the write-rule table)", () => {
  it("condition true, tick false -> ticked and marked auto", () => {
    const r = applySync(state(), { ...NONE, passportInfo: true });
    expect(r.state).toMatchObject({ passportInfo: true, passportInfoAuto: true });
    expect(r.events.map((e) => e.what)).toEqual(["Passport info complete"]);
  });
  it("condition true, tick already true -> no change (a manual tick stays manual)", () => {
    const s = state({ passportInfo: true, passportInfoAuto: false });
    const r = applySync(s, ALL);
    expect(r.state.passportInfoAuto).toBe(false);
    expect(r.events.map((e) => e.kind)).not.toContain("passport_info_on");
  });
  it("condition false, tick true and auto -> cleared, and completed is cleared with it", () => {
    const s = state({ checkIn: true, checkInAuto: true, ticketsInHouse: true, passportInfo: true, ticketsPickUp: true, completed: true });
    const r = applySync(s, { ...ALL, checkIn: false });
    expect(r.state).toMatchObject({ checkIn: false, checkInAuto: false, completed: false });
    expect(r.events.map((e) => e.what)).toEqual(["Check-in undone", "Booking reopened"]);
  });
  it("a dropped step that clears completed also records 'Booking reopened'", () => {
    const s = state({ checkIn: true, checkInAuto: true, ticketsInHouse: true, passportInfo: true, ticketsPickUp: true, completed: true });
    const r = applySync(s, { ...ALL, checkIn: false });
    expect(r.events.map((e) => e.what)).toEqual(["Check-in undone", "Booking reopened"]);
  });
  it("a dropped step with completed already off adds no reopen event", () => {
    const s = state({ checkIn: true, checkInAuto: true });
    expect(applySync(s, NONE).events.map((e) => e.what)).toEqual(["Check-in undone"]);
  });
  it("condition false, tick true by hand -> the manual tick stands", () => {
    const s = state({ ticketsInHouse: true, ticketsInHouseAuto: false, completed: true });
    const r = applySync(s, NONE);
    expect(r.state.ticketsInHouse).toBe(true);
    expect(r.state.completed).toBe(true);
    expect(r.events).toEqual([]);
  });
  it("never touches the paid tick or the pick-up", () => {
    const s = state({ fullyPaid: true, ticketsPickUp: true, ticketsPickUpMethod: "posted" });
    expect(applySync(s, NONE).state).toMatchObject({ fullyPaid: true, ticketsPickUp: true, ticketsPickUpMethod: "posted" });
  });
  it("syncChanges is true only when a sync would write", () => {
    expect(syncChanges(state(), NONE)).toBe(false);
    expect(syncChanges(state(), ALL)).toBe(true);
    expect(syncChanges(state({ ...{ passportInfo: true, ticketsInHouse: true, checkIn: true }, passportInfoAuto: true, ticketsInHouseAuto: true, checkInAuto: true }), ALL)).toBe(false);
  });
  it("is idempotent", () => {
    const once = applySync(state(), ALL).state;
    expect(applySync(once, ALL).events).toEqual([]);
  });
});

describe("manual ticks and unticks (Departures)", () => {
  it("manual tick -> ticked, not auto", () => {
    const r = applyDepartureCheck(state(), "passportInfo", true, NONE, PICK);
    expect(r.state).toMatchObject({ passportInfo: true, passportInfoAuto: false });
  });
  it("manual untick with the condition false -> off, auto off, completed off", () => {
    const s = state({ checkIn: true, checkInAuto: false, completed: true });
    const r = applyDepartureCheck(s, "checkIn", false, NONE, PICK);
    expect(r.state).toMatchObject({ checkIn: false, checkInAuto: false, completed: false });
    expect(r.notices).toEqual([]);
  });
  it("manual untick with the condition true -> stays done as derived, with a notice saying why", () => {
    const s = state({ checkIn: true, checkInAuto: false });
    const r = applyDepartureCheck(s, "checkIn", false, ALL, PICK);
    expect(r.state).toMatchObject({ checkIn: true, checkInAuto: true });
    expect(r.notices).toEqual(["Still done: boarding passes are in for everyone"]);
    expect(r.events).toEqual([]);
  });
  it("tickets pick up from Departures has no method; unticking clears all four pick-up fields and completed", () => {
    const on = applyDepartureCheck(state(), "ticketsPickUp", true, NONE, { ...PICK, method: "posted" });
    expect(on.state).toMatchObject({ ticketsPickUp: true, ticketsPickUpMethod: null, ticketsPickUpBy: "u1", ticketsPickUpByName: "Sam" });
    expect(on.events[0]?.effect).toBe("Method not recorded. Departures: Tickets pick up ticked.");
    const off = applyDepartureCheck({ ...on.state, completed: true }, "ticketsPickUp", false, NONE, PICK);
    expect(off.state).toMatchObject({ ticketsPickUp: false, ticketsPickUpMethod: null, ticketsPickUpBy: null, ticketsPickUpByName: null, ticketsPickUpAt: null, completed: false });
  });
  it("completed needs the four (400) and can be reopened", () => {
    expect(() => applyDepartureCheck(state(), "completed", true, ALL, PICK)).toThrowError(expect.objectContaining({ statusCode: 400, message: "Tick the four checks first" }));
    const four = state({ checkIn: true, ticketsInHouse: true, passportInfo: true, ticketsPickUp: true });
    const done = applyDepartureCheck(four, "completed", true, ALL, PICK);
    expect(done.state.completed).toBe(true);
    expect(done.events[0]?.what).toBe("Booking completed");
    expect(applyDepartureCheck(done.state, "completed", false, ALL, PICK).events[0]?.what).toBe("Booking reopened");
  });
});

describe("applyStepAction (tab)", () => {
  it("markCheckedIn / undoCheckIn", () => {
    const on = applyStepAction(state(), { action: "markCheckedIn" }, NONE, PICK, "Lanzarote");
    expect(on.state).toMatchObject({ checkIn: true, checkInAuto: false });
    expect(on.notices).toEqual(["Lanzarote: checked in."]);
    const off = applyStepAction(on.state, { action: "undoCheckIn" }, NONE, PICK, "Lanzarote");
    expect(off.state.checkIn).toBe(false);
  });
  it("undoCheckIn with boarding passes in keeps it done and says so (no false 'undone' notice)", () => {
    const r = applyStepAction(state({ checkIn: true }), { action: "undoCheckIn" }, ALL, PICK, "Lanzarote");
    expect(r.state.checkIn).toBe(true);
    expect(r.notices).toEqual(["Lanzarote: still done: boarding passes are in for everyone"]);
  });
  it("a Departures pick-up tick on an already picked-up step keeps method/by/at and writes no event", () => {
    const s = state({ ticketsPickUp: true, ticketsPickUpMethod: "posted", ticketsPickUpBy: "u9", ticketsPickUpByName: "Old", ticketsPickUpAt: new Date("2026-01-01T00:00:00Z") });
    const r = applyDepartureCheck(s, "ticketsPickUp", true, NONE, PICK);
    expect(r.events).toEqual([]);
    expect(r.state).toEqual(s);
  });
  it("the tab's setPickUp writes only when the method changes", () => {
    const s = state({ ticketsPickUp: true, ticketsPickUpMethod: "posted", ticketsPickUpBy: "u9" });
    expect(applyStepAction(s, { action: "setPickUp", method: "posted" }, NONE, PICK, "Crete").events).toEqual([]);
    const changed = applyStepAction(s, { action: "setPickUp", method: "emailed" }, NONE, PICK, "Crete");
    expect(changed.state).toMatchObject({ ticketsPickUpMethod: "emailed", ticketsPickUpBy: "u1" });
    expect(changed.events).toHaveLength(1);
  });
  it("setPickUp stores the method, who and when", () => {
    const r = applyStepAction(state(), { action: "setPickUp", method: "in_shop" }, NONE, PICK, "Crete");
    expect(r.state).toMatchObject({ ticketsPickUp: true, ticketsPickUpMethod: "in_shop", ticketsPickUpBy: "u1", ticketsPickUpAt: NOW });
    expect(r.events[0]?.effect).toBe("Collected in shop. Departures: Tickets pick up ticked.");
  });
  it("complete with a step open is refused: Finish the other four steps first", () => {
    expect(() => applyStepAction(state({ checkIn: true }), { action: "complete" }, ALL, PICK, "Crete")).toThrowError(
      expect.objectContaining({ statusCode: 400, message: "Finish the other four steps first" }),
    );
  });
  it("undoManual works only on a hand-ticked step", () => {
    expect(() => applyStepAction(state({ passportInfo: true, passportInfoAuto: true }), { action: "undoManual", step: "passportInfo" }, ALL, PICK, "x")).toThrowError(
      expect.objectContaining({ statusCode: 400 }),
    );
    const r = applyStepAction(state({ passportInfo: true, passportInfoAuto: false, completed: true }), { action: "undoManual", step: "passportInfo" }, NONE, PICK, "Crete");
    expect(r.state).toMatchObject({ passportInfo: false, completed: false });
  });
  it("reopen on a booking that is not completed does nothing", () => {
    const r = applyStepAction(state(), { action: "reopen" }, NONE, PICK, "Crete");
    expect(r.events).toEqual([]);
  });
});

describe("history wording", () => {
  it("steps", () => {
    expect(stepHistory("passportInfo", true)).toMatchObject({ what: "Passport info complete", effect: "Customer Hub: passports done. Departures: Passport info ticked." });
    expect(stepHistory("passportInfo", false)).toMatchObject({ what: "Passport info incomplete", effect: "Customer Hub: passports to do. Departures: Passport info unticked." });
    expect(stepHistory("ticketsInHouse", true)).toMatchObject({ what: "Tickets in house", effect: "Customer Hub: tickets step done. Departures: Tickets in house ticked." });
    expect(stepHistory("ticketsInHouse", false)).toMatchObject({ what: "Tickets removed", effect: "Customer Hub: tickets step to do. Departures: Tickets in house unticked." });
    expect(stepHistory("checkIn", true)).toMatchObject({ what: "Checked in", effect: "Customer Hub: check-in done. Departures: Check in ticked." });
    expect(stepHistory("checkIn", false)).toMatchObject({ what: "Check-in undone", effect: "Customer Hub: check-in to do. Departures: Check in unticked." });
    expect(stepHistory("ticketsPickUp", true, "emailed")).toMatchObject({ what: "Tickets picked up", effect: "Emailed to client. Departures: Tickets pick up ticked." });
    expect(stepHistory("ticketsPickUp", true, "posted").effect).toBe("Posted to client. Departures: Tickets pick up ticked.");
    expect(stepHistory("ticketsPickUp", false)).toMatchObject({ what: "Pick-up undone", effect: "Departures: Tickets pick up unticked." });
    expect(stepHistory("completed", true)).toMatchObject({ what: "Booking completed", effect: "Customer Hub and Departures: marked completed." });
    expect(stepHistory("completed", false)).toMatchObject({ what: "Booking reopened", effect: "Customer Hub and Departures: no longer completed." });
  });
  it("files, passports and passengers", () => {
    expect(filesUploadedHistory("Tickets", 1)).toMatchObject({ what: "Tickets: 1 file uploaded", effect: "Added to the client's Customer Hub." });
    expect(filesUploadedHistory("Boarding passes", 3).what).toBe("Boarding passes: 3 files uploaded");
    expect(visibilityHistory("a.pdf", true)).toMatchObject({ what: "Shared with client", effect: "a.pdf added to the Customer Hub." });
    expect(visibilityHistory("a.pdf", false)).toMatchObject({ what: "Hidden from client", effect: "a.pdf removed from the Customer Hub." });
    expect(fileDeletedHistory("a.pdf")).toMatchObject({ what: "a.pdf deleted", effect: "Removed from the booking and the Customer Hub." });
    expect(passportSavedHistory("Ann")).toMatchObject({ what: "Passport saved in Customer Hub", effect: "Ann's details were saved by the client." });
    expect(passengersChangedHistory(3).effect).toBe("Now 3 passengers on this booking.");
    expect(passengersChangedHistory(1).effect).toBe("Now 1 passenger on this booking.");
  });
});

describe("diffState", () => {
  it("lists only the changed columns", () => {
    expect(diffState(state(), state({ checkIn: true, checkInAuto: true }))).toEqual({ checkIn: true, checkInAuto: true });
    expect(diffState(state(), state())).toEqual({});
    expect(diffState(state({ ticketsPickUpAt: NOW }), state({ ticketsPickUpAt: new Date(NOW) }))).toEqual({});
  });
});

describe("status, days to go and money", () => {
  const four = { checkIn: true, ticketsInHouse: true, passportInfo: true, ticketsPickUp: true };
  it("status: completed > travelled > ready > upcoming", () => {
    expect(statusOf(state({ ...four, completed: true }), "2027-01-01", "2026-12-09")).toBe("completed");
    expect(statusOf(state(four), "2026-12-01", "2026-12-09")).toBe("travelled");
    expect(statusOf(state(four), "2027-01-01", "2026-12-09")).toBe("ready");
    expect(statusOf(state({ checkIn: true }), "2027-01-01", "2026-12-09")).toBe("upcoming");
    expect(statusOf(state(), "2026-12-09", "2026-12-09")).toBe("upcoming");
  });
  it("days to go is null on the day and after", () => {
    expect(daysToGo("2026-12-19", "2026-12-09")).toBe(10);
    expect(daysToGo("2026-12-09", "2026-12-09")).toBeNull();
    expect(daysToGo("2026-12-01", "2026-12-09")).toBeNull();
  });
  it("money line: Paid when the shared paid rule says so, else the due date in force and whether it is due now (never an amount)", () => {
    expect(moneyLine(true, false, "2027-03-01", "2026-11-23", "2026-12-09")).toEqual({ state: "paid" });
    expect(moneyLine(false, true, "2027-03-01", "2026-11-23", "2026-12-09")).toEqual({ state: "balanceDue", date: "2026-11-23", dueNow: true, noPrice: false });
    expect(moneyLine(false, true, "2027-06-01", "2027-02-23", "2026-12-09")).toEqual({ state: "balanceDue", date: "2027-02-23", dueNow: false, noPrice: false });
    // No price: never owing, so never due now, however late the date.
    expect(moneyLine(false, false, "2027-03-01", "2026-11-23", "2026-12-09")).toEqual({ state: "balanceDue", date: "2026-11-23", dueNow: false, noPrice: true });
    // A booking paid in full is never "no price", whatever its total.
    expect(moneyLine(true, false, "2027-03-01", "2026-11-23", "2026-12-09")).toEqual({ state: "paid" });
    // A moved due date is the one shown, and the boundary day itself is due.
    expect(moneyLine(false, true, "2027-03-01", "2026-12-09", "2026-12-09")).toEqual({ state: "balanceDue", date: "2026-12-09", dueNow: true, noPrice: false });
  });
});

describe("steps, actions and sub-texts", () => {
  const onBooking = [pax("lead"), pax("p1", { nationality: null })];
  const steps = (s: ChecksState, canEdit = true) => buildSteps({ state: s, onBooking, returnDate: "2027-08-08", ticketFiles: 2, boardingFiles: 1, canEdit });

  it("fresh booking: the first step is next, with the right actions and counts", () => {
    const [passport, tickets, checkIn, pickUp, completed] = steps(state());
    expect(passport).toMatchObject({ key: "passportInfo", done: false, isNext: true, sub: "1 of 2 passengers ready", actions: [{ type: "goToDetails" }] });
    expect(tickets).toMatchObject({ isNext: false, sub: "No ticket files uploaded yet", actions: [] });
    expect(checkIn).toMatchObject({ sub: "1 of 2 boarding passes", actions: [{ type: "markCheckedIn" }] });
    expect(pickUp.actions).toEqual([{ type: "setPickUp" }]);
    expect(completed.actions).toEqual([{ type: "complete", disabled: true }]);
    expect(completed.sub).toBe("Finish the other four steps first");
  });
  it("derived done vs hand-ticked: source, sub-text and undo", () => {
    const derived = steps(state({ passportInfo: true, passportInfoAuto: true, ticketsInHouse: true, ticketsInHouseAuto: true }));
    expect(derived[0]).toMatchObject({ done: true, source: "derived", sub: "Passport details complete for everyone", actions: [] });
    expect(derived[1]).toMatchObject({ source: "derived", sub: "2 ticket files uploaded" });
    const manual = steps(state({ passportInfo: true, ticketsInHouse: true, checkIn: true }));
    expect(manual[0]).toMatchObject({ source: "manual", sub: "Marked done by hand", actions: [{ type: "undoManual", step: "passportInfo" }] });
    expect(manual[1].actions).toEqual([{ type: "undoManual", step: "ticketsInHouse" }]);
    expect(manual[2]).toMatchObject({ source: "manual", actions: [{ type: "undoCheckIn" }] });
    expect(manual[0].isNext).toBe(false);
    expect(manual.find((s) => s.isNext)?.key).toBe("ticketsPickUp");
  });
  it("pick-up sub-texts", () => {
    expect(steps(state({ ticketsPickUp: true, ticketsPickUpMethod: "in_shop" }))[3].sub).toBe("Collected in shop");
    expect(steps(state({ ticketsPickUp: true, ticketsPickUpMethod: "emailed" }))[3].sub).toBe("Emailed to client");
    expect(steps(state({ ticketsPickUp: true, ticketsPickUpMethod: "posted" }))[3].sub).toBe("Posted to client");
    expect(steps(state({ ticketsPickUp: true }))[3].sub).toBe("Marked done, method not recorded");
  });
  it("complete is enabled once the four are done; completed offers reopen", () => {
    const four = state({ checkIn: true, ticketsInHouse: true, passportInfo: true, ticketsPickUp: true });
    expect(steps(four)[4].actions).toEqual([{ type: "complete", disabled: false }]);
    expect(steps({ ...four, completed: true })[4].actions).toEqual([{ type: "reopen" }]);
  });
  it("read-only: no actions anywhere", () => {
    expect(steps(state(), false).every((s) => s.actions.length === 0)).toBe(true);
  });
});

describe("documents", () => {
  const f = (id: string, section: BookingFileFact["section"], at = "2026-12-01T10:00:00Z"): BookingFileFact => ({
    id, clientId: "c1", bookingId: "b1", name: id, sizeBytes: 10, uploadedAt: new Date(at), clientVisible: true, category: null, section,
  });
  it("always the four sections; other only when it has files; boarding needs one per passenger", () => {
    const groups = buildDocuments([f("a", "tickets"), f("b", "tickets", "2026-12-05T10:00:00Z")], 3);
    expect(groups.map((g) => g.section)).toEqual(["confirmation", "tickets", "boarding", "vouchers"]);
    expect(groups.find((g) => g.section === "boarding")?.needed).toBe(3);
    expect(groups.find((g) => g.section === "tickets")?.needed).toBe(1);
    expect(groups.find((g) => g.section === "tickets")?.files.map((x) => x.id)).toEqual(["b", "a"]);
    expect(buildDocuments([f("z", "other")], 1).map((g) => g.section)).toContain("other");
  });
});

describe("buildCard and ordering", () => {
  const facts: BookingFacts = {
    bookingId: "b1", transactionId: "t1", clientId: "c1", orgId: "o1", title: null, destination: "Lanzarote", reference: "HAY-1",
    travelDate: "2027-03-01", nights: 7, adult: 2, child: 1, infant: 0, operatorName: "Jet2", effectiveDue: "2026-11-23", paidInFull: false, owing: true,
    clientTitle: "Mr", clientFirstName: "Ann", clientSurname: "Lee", clientDob: "1985-01-01", clientDeleted: false,
  };
  const all = [pax("lead", { name: "Ann Lee" }), pax("p1", { name: "Tom Lee", passportNumber: null })];
  const card = (over: Partial<Parameters<typeof buildCard>[0]> = {}) =>
    buildCard({ facts, state: state(), all, onBookingIds: new Set(["lead", "p1"]), explicit: false, files: [], history: [], canEdit: true, today: "2026-12-09", ...over });

  it("puts the facts together without money amounts or passport numbers", () => {
    const c = card();
    expect(c).toMatchObject({
      bookingId: "b1", title: "Lanzarote", travelDate: "2027-03-01", returnDate: "2027-03-08", nights: 7, passengerCount: 2, partySize: 3,
      passengersExplicit: false, status: "upcoming", daysToGo: 82, doneCount: 0, canEdit: true,
    });
    expect(c.money).toEqual({ state: "balanceDue", date: "2026-11-23", dueNow: true, noPrice: false });
    expect(c.passengers.map((p) => [p.id, p.flag])).toEqual([["lead", null], ["p1", "missing"]]);
    const json = JSON.stringify(c);
    expect(json).not.toContain("123456789");
    expect(json).not.toMatch(/salesPrice|commission|amount/i);
  });
  it("the head count mismatch is just data: passengerCount differs from partySize and nothing is blocked", () => {
    expect(card({ onBookingIds: new Set(["lead"]) }).passengerCount).toBe(1);
  });
  it("zero nights: return date = travel date and nights null", () => {
    const c = card({ facts: { ...facts, nights: 0 } });
    expect(c.returnDate).toBe(c.travelDate);
    expect(c.nights).toBeNull();
  });
  it("only the newest three history rows, newest first", () => {
    const rows = [1, 2, 3, 4].map((n) => ({ id: `h${n}`, what: `w${n}`, effect: null, at: new Date(`2026-12-0${n}T10:00:00Z`), actorName: "Sam" }));
    expect(card({ history: rows }).history.map((h) => h.id)).toEqual(["h4", "h3", "h2"]);
  });
  it("orders not-yet-returned bookings soonest first, then returned ones most recent first", () => {
    const list = [
      { travelDate: "2026-10-01", returnDate: "2026-10-08" },
      { travelDate: "2027-05-01", returnDate: "2027-05-08" },
      { travelDate: "2026-12-20", returnDate: "2026-12-27" },
      { travelDate: "2026-11-01", returnDate: "2026-11-08" },
    ];
    expect(orderCards(list, "2026-12-09").map((c) => c.travelDate)).toEqual(["2026-12-20", "2027-05-01", "2026-11-01", "2026-10-01"]);
  });
});
