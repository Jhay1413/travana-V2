import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../config/database", () => ({ withDbTransaction: vi.fn(async (fn: () => Promise<unknown>) => fn()) }));
vi.mock("../client/client-file.repository", () => ({ clientFileRepository: { findByBookingIds: vi.fn() } }));
vi.mock("../client-passenger/client-passenger.repository", () => ({ clientPassengerRepository: { findByClients: vi.fn() } }));
vi.mock("../departures/departures.repository", () => ({
  departuresRepository: { findStates: vi.fn(), lockState: vi.fn(), writeState: vi.fn(), findUserName: vi.fn() },
}));
vi.mock("./booking-checklist.repository", () => ({
  bookingChecklistRepository: { findById: vi.fn(), findByIds: vi.fn(), findLiveIdsByClient: vi.fn(), findLiveIdByTransaction: vi.fn() },
}));
vi.mock("./booking-history.repository", () => ({ bookingHistoryRepository: { insertMany: vi.fn() } }));
vi.mock("./booking-passenger.repository", () => ({ bookingPassengerRepository: { findLinks: vi.fn() } }));

import { clientFileRepository } from "../client/client-file.repository";
import { clientPassengerRepository } from "../client-passenger/client-passenger.repository";
import { departuresRepository } from "../departures/departures.repository";
import { bookingChecklistRepository } from "./booking-checklist.repository";
import { bookingHistoryRepository } from "./booking-history.repository";
import { bookingPassengerRepository } from "./booking-passenger.repository";
import { DEFAULT_STATE } from "./booking-checklist.math";
import { bookingChecklistSync, loadContexts, mutateBooking, staffActor } from "./booking-checklist-sync.service";
import { CUSTOMER_HUB_ACTOR, SYSTEM_ACTOR, type BookingFacts, type ChecksState } from "./booking-checklist.types";

const FACTS: BookingFacts = {
  bookingId: "b1", transactionId: "t1", clientId: "c1", orgId: "o1", title: "Crete", destination: null, reference: "HAY-1",
  travelDate: "2027-08-01", nights: 7, adult: 2, child: 0, infant: 0, operatorName: null, effectiveDue: "2027-04-25", paidInFull: false, owing: true,
  clientTitle: "Mr", clientFirstName: "Ann", clientSurname: "Lee", clientDob: "1985-01-01", clientDeleted: false,
};
const state = (over: Partial<ChecksState> = {}): ChecksState => ({ ...DEFAULT_STATE, ...over });

function leadRow(over: Record<string, unknown> = {}) {
  return {
    id: "lead-row", clientId: "c1", isLead: true, title: null, firstName: "", surname: "", dateOfBirth: null, passportNumber: "123456789",
    passportExpiry: "2032-01-01", passportNonUk: false, nationality: "British", sex: null, passportIssueDate: null,
    createdAt: new Date(), updatedAt: new Date(), ...over,
  } as never;
}
function file(id: string, category: string, over: Record<string, unknown> = {}) {
  return {
    id, clientId: "c1", filename: `client-files/${id}.pdf`, originalName: `${id}.pdf`, title: null, mimeType: "application/pdf", size: 5,
    category, allocationType: "booking", allocationId: "b1", clientVisible: true, uploadedBy: null, createdAt: new Date("2026-12-01T10:00:00Z"), ...over,
  } as never;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(bookingChecklistRepository.findByIds).mockResolvedValue([FACTS]);
  vi.mocked(bookingChecklistRepository.findById).mockResolvedValue(FACTS);
  vi.mocked(departuresRepository.findStates).mockResolvedValue(new Map());
  vi.mocked(departuresRepository.lockState).mockResolvedValue(state());
  vi.mocked(bookingPassengerRepository.findLinks).mockResolvedValue(new Map());
  vi.mocked(clientFileRepository.findByBookingIds).mockResolvedValue([]);
  vi.mocked(clientPassengerRepository.findByClients).mockResolvedValue(new Map([["c1", [leadRow()]]]));
});

describe("loadContexts", () => {
  it("builds the lead from the client record when there is no lead row, and uses the stored state", async () => {
    vi.mocked(clientPassengerRepository.findByClients).mockResolvedValue(new Map());
    const [ctx] = await loadContexts([FACTS]);
    expect(ctx?.all).toEqual([expect.objectContaining({ id: "lead", isLead: true, name: "Ann Lee", dateOfBirth: "1985-01-01", passportNumber: null })]);
    expect(ctx?.state).toEqual(DEFAULT_STATE);
    expect(ctx?.cond).toEqual({ passportInfo: false, ticketsInHouse: false, checkIn: false });
  });

  it("counts ticket and boarding files of the booking's own client only (a file on another client never counts)", async () => {
    vi.mocked(clientFileRepository.findByBookingIds).mockResolvedValue([
      file("t1", "Tickets"), file("bp1", "Boarding passes"), file("evil", "Tickets", { clientId: "someone-else" }),
    ]);
    const [ctx] = await loadContexts([FACTS]);
    expect(ctx?.files.map((f) => f.id).sort()).toEqual(["bp1", "t1"]);
    expect(ctx?.cond).toMatchObject({ ticketsInHouse: true, checkIn: true, passportInfo: true });
  });

  it("an explicit passenger list is respected", async () => {
    vi.mocked(clientPassengerRepository.findByClients).mockResolvedValue(
      new Map([["c1", [leadRow(), leadRow({ id: "p1", isLead: false, firstName: "Tom", surname: "Lee", passportNumber: null })]]]),
    );
    vi.mocked(bookingPassengerRepository.findLinks).mockResolvedValue(new Map([["b1", ["lead-row"]]]));
    const [ctx] = await loadContexts([FACTS]);
    expect(ctx?.explicit).toBe(true);
    expect(ctx?.onBooking.map((p) => p.id)).toEqual(["lead-row"]);
    expect(ctx?.cond.passportInfo).toBe(true);
  });
});

describe("loadContexts batching", () => {
  it("reads the saved passengers of every client in ONE call", async () => {
    const other: BookingFacts = { ...FACTS, bookingId: "b2", clientId: "c2" };
    const third: BookingFacts = { ...FACTS, bookingId: "b3" }; // same client as b1
    vi.mocked(clientPassengerRepository.findByClients).mockResolvedValue(
      new Map([["c1", [leadRow()]], ["c2", [leadRow({ id: "x", clientId: "c2" })]]]),
    );
    const out = await loadContexts([FACTS, other, third]);
    expect(clientPassengerRepository.findByClients).toHaveBeenCalledTimes(1);
    expect(clientPassengerRepository.findByClients).toHaveBeenCalledWith(["c1", "c2"]);
    expect(out.map((c) => c.all[0]?.id)).toEqual(["lead-row", "x", "lead-row"]);
  });
});

describe("mutateBooking stamp", () => {
  const actor = { type: "staff", id: "u1", name: "Sam" } as const;

  it("a refused untick (the data still says done) writes no stamp", async () => {
    const done = state({ checkIn: true, checkInAuto: true });
    vi.mocked(departuresRepository.lockState).mockResolvedValue(done);
    await mutateBooking("b1", actor, () => ({ state: done, events: [], notices: ["Still done"] }), { fallbackWhat: "Check in unticked" });
    expect(departuresRepository.writeState).not.toHaveBeenCalled();
  });

  it("without a notice the fallback stamp is still written", async () => {
    await mutateBooking("b1", actor, () => ({ state: state(), events: [], notices: [] }), { fallbackWhat: "Check in ticked" });
    expect(departuresRepository.writeState).toHaveBeenCalledWith("b1", {}, expect.objectContaining({ what: "Check in ticked" }));
  });
});

describe("sync", () => {
  it("writes nothing and opens no transaction when the stored ticks already match the data", async () => {
    vi.mocked(departuresRepository.findStates).mockResolvedValue(new Map([["b1", state({ passportInfo: true, passportInfoAuto: true })]]));
    expect(await bookingChecklistSync.syncMany(["b1"])).toBe(0);
    expect(departuresRepository.lockState).not.toHaveBeenCalled();
    expect(departuresRepository.writeState).not.toHaveBeenCalled();
    expect(bookingHistoryRepository.insertMany).not.toHaveBeenCalled();
  });

  it("ticks Passport info (auto) under the row lock, stamps who did it and writes one history row", async () => {
    expect(await bookingChecklistSync.syncMany(["b1"], CUSTOMER_HUB_ACTOR)).toBe(1);
    expect(departuresRepository.lockState).toHaveBeenCalledWith("o1", "b1");
    expect(departuresRepository.writeState).toHaveBeenCalledWith(
      "b1",
      { passportInfo: true, passportInfoAuto: true },
      expect.objectContaining({ by: null, byName: "Customer Hub", what: "Passport info complete" }),
    );
    expect(bookingHistoryRepository.insertMany).toHaveBeenCalledWith(
      "o1", "b1", [expect.objectContaining({ what: "Passport info complete" })], CUSTOMER_HUB_ACTOR,
    );
  });

  it("clears an auto tick that the data no longer supports, and the completed tick with it", async () => {
    const stale = state({ ticketsInHouse: true, ticketsInHouseAuto: true, passportInfo: true, passportInfoAuto: true, checkIn: true, ticketsPickUp: true, completed: true });
    vi.mocked(departuresRepository.findStates).mockResolvedValue(new Map([["b1", stale]]));
    vi.mocked(departuresRepository.lockState).mockResolvedValue(stale);
    await bookingChecklistSync.syncMany(["b1"]);
    expect(departuresRepository.writeState).toHaveBeenCalledWith(
      "b1",
      expect.objectContaining({ ticketsInHouse: false, ticketsInHouseAuto: false, completed: false }),
      expect.objectContaining({ byName: "System" }),
    );
  });

  it("a manual tick survives a false condition (nothing written)", async () => {
    vi.mocked(departuresRepository.findStates).mockResolvedValue(new Map([["b1", state({ ticketsInHouse: true, ticketsInHouseAuto: false, passportInfo: true, passportInfoAuto: true })]]));
    expect(await bookingChecklistSync.syncMany(["b1"])).toBe(0);
    expect(departuresRepository.writeState).not.toHaveBeenCalled();
  });

  it("never throws: a failing read or write is swallowed", async () => {
    vi.mocked(departuresRepository.findStates).mockRejectedValue(new Error("boom"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(bookingChecklistSync.syncMany(["b1"])).resolves.toBe(0);
    vi.mocked(departuresRepository.findStates).mockResolvedValue(new Map());
    vi.mocked(departuresRepository.writeState).mockRejectedValue(new Error("write failed"));
    await expect(bookingChecklistSync.syncBooking("b1")).resolves.toBe(0);
    warn.mockRestore();
  });

  it("syncClient syncs every live booking of that client; syncTransaction the booking on the deal", async () => {
    vi.mocked(bookingChecklistRepository.findLiveIdsByClient).mockResolvedValue(["b1"]);
    await bookingChecklistSync.syncClient("c1", SYSTEM_ACTOR);
    expect(bookingChecklistRepository.findLiveIdsByClient).toHaveBeenCalledWith("c1");
    expect(bookingChecklistRepository.findByIds).toHaveBeenCalledWith(["b1"]);
    vi.mocked(bookingChecklistRepository.findLiveIdByTransaction).mockResolvedValue("b1");
    await bookingChecklistSync.syncTransaction("t1");
    expect(bookingChecklistRepository.findLiveIdByTransaction).toHaveBeenCalledWith("t1");
  });

  it("a booking that is not live is skipped", async () => {
    vi.mocked(bookingChecklistRepository.findByIds).mockResolvedValue([]);
    expect(await bookingChecklistSync.syncMany(["gone"])).toBe(0);
    expect(departuresRepository.lockState).not.toHaveBeenCalled();
  });
});

describe("mutateBooking", () => {
  it("404s a booking that is not live", async () => {
    vi.mocked(bookingChecklistRepository.findById).mockResolvedValue(null);
    await expect(mutateBooking("b1", SYSTEM_ACTOR, () => ({ state: state(), events: [], notices: [] }))).rejects.toMatchObject({ statusCode: 404 });
  });

  it("stamps the staff member on a write and records the history as them", async () => {
    const actor = { type: "staff" as const, id: "u1", name: "Sam" };
    await mutateBooking("b1", actor, (ctx) => ({
      state: { ...ctx.state, checkIn: true },
      events: [{ kind: "check_in_on", what: "Checked in", effect: "x" }],
      notices: [],
    }));
    expect(departuresRepository.writeState).toHaveBeenCalledWith("b1", { checkIn: true }, expect.objectContaining({ by: "u1", byName: "Sam", what: "Checked in" }));
    expect(bookingHistoryRepository.insertMany).toHaveBeenCalledWith("o1", "b1", [expect.objectContaining({ what: "Checked in" })], actor);
  });

  it("runs the 'before' hook after the lock and before the data is read", async () => {
    const order: string[] = [];
    vi.mocked(departuresRepository.lockState).mockImplementation(async () => { order.push("lock"); return state(); });
    vi.mocked(bookingPassengerRepository.findLinks).mockImplementation(async () => { order.push("read"); return new Map(); });
    await mutateBooking("b1", SYSTEM_ACTOR, (ctx) => ({ state: ctx.state, events: [], notices: [] }), { before: async () => { order.push("before"); } });
    expect(order).toEqual(["lock", "before", "read"]);
  });

  it("a stamp is written even without a change when a fallback text is given (Departures behaviour)", async () => {
    await mutateBooking("b1", { type: "staff", id: "u1", name: "Sam" }, (ctx) => ({ state: ctx.state, events: [], notices: [] }), { fallbackWhat: "Check in unticked" });
    expect(departuresRepository.writeState).toHaveBeenCalledWith("b1", {}, expect.objectContaining({ what: "Check in unticked" }));
  });
});

describe("staffActor", () => {
  it("looks the name up; no user means no lookup", async () => {
    vi.mocked(departuresRepository.findUserName).mockResolvedValue("Sam");
    expect(await staffActor({ userId: "u1" })).toEqual({ type: "staff", id: "u1", name: "Sam" });
    expect(await staffActor({ userId: null })).toEqual({ type: "staff", id: null, name: null });
  });
});
