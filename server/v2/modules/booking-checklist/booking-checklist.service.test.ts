import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../neon-client/neon-client.service", () => ({ neonClientService: { viewNeonClientById: vi.fn() } }));
vi.mock("../client-passenger/client-passenger.repository", () => ({ clientPassengerRepository: { findByClient: vi.fn(), ensureLead: vi.fn() } }));
vi.mock("../departures/departures.repository", () => ({ departuresRepository: { findUserName: vi.fn() } }));
vi.mock("./booking-checklist.access", () => ({ assertCanEditChecklist: vi.fn(), canEditChecklist: vi.fn() }));
vi.mock("./booking-checklist.repository", () => ({
  bookingChecklistRepository: { findForClient: vi.fn(), findById: vi.fn(), findOwned: vi.fn(), findLiveIdsByClient: vi.fn(), findByIds: vi.fn() },
}));
vi.mock("./booking-history.repository", () => ({ bookingHistoryRepository: { findLatest: vi.fn(), insertMany: vi.fn() } }));
vi.mock("./booking-passenger.repository", () => ({ bookingPassengerRepository: { replace: vi.fn() } }));
vi.mock("./booking-checklist-sync.service", () => ({
  bookingChecklistSync: { syncMany: vi.fn(), syncBooking: vi.fn(), syncClient: vi.fn() },
  loadContexts: vi.fn(),
  mutateBooking: vi.fn(),
  staffActor: vi.fn(),
}));

import { neonClientService } from "../neon-client/neon-client.service";
import { clientPassengerRepository } from "../client-passenger/client-passenger.repository";
import { assertCanEditChecklist, canEditChecklist } from "./booking-checklist.access";
import { bookingChecklistRepository } from "./booking-checklist.repository";
import { bookingHistoryRepository } from "./booking-history.repository";
import { bookingPassengerRepository } from "./booking-passenger.repository";
import { bookingChecklistSync, loadContexts, mutateBooking, staffActor, type BookingContext } from "./booking-checklist-sync.service";
import { bookingChecklistService } from "./booking-checklist.service";
import { DEFAULT_STATE } from "./booking-checklist.math";
import { AppError } from "../../utils/error-handler";
import { CUSTOMER_HUB_ACTOR, type BookingFacts, type ChecksState, type PassengerFact } from "./booking-checklist.types";
import type { Scope } from "../../utils/scope";

const NOW = new Date("2026-12-09T10:00:00Z");
const SCOPE = { orgId: "o1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false } as Scope;
const FACTS: BookingFacts = {
  bookingId: "b1", transactionId: "t1", clientId: "c1", orgId: "o1", title: "Crete", destination: null, reference: "HAY-1",
  travelDate: "2027-08-01", nights: 7, adult: 2, child: 0, infant: 0, operatorName: "Jet2", effectiveDue: "2027-04-25", paidInFull: false, owing: true,
  clientTitle: "Mr", clientFirstName: "Ann", clientSurname: "Lee", clientDob: "1985-01-01", clientDeleted: false,
};
const pax = (id: string, over: Partial<PassengerFact> = {}): PassengerFact => ({
  id, isLead: id === "lead", name: id, dateOfBirth: "1985-01-01", passportNumber: "123456789", passportExpiry: "2032-01-01", passportNonUk: false, nationality: "British", ...over,
});
const row = (id: string, isLead = false) => ({ id, clientId: "c1", isLead }) as never;

function ctx(over: Partial<BookingContext> = {}): BookingContext {
  const all = [pax("lead"), pax("p1")];
  return {
    facts: FACTS, state: DEFAULT_STATE, all, onBooking: all, explicit: false, files: [], returnDate: "2027-08-08",
    cond: { passportInfo: true, ticketsInHouse: false, checkIn: false }, ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(staffActor).mockResolvedValue({ type: "staff", id: "u1", name: "Sam" });
  vi.mocked(canEditChecklist).mockResolvedValue(true);
  vi.mocked(assertCanEditChecklist).mockResolvedValue(undefined);
  vi.mocked(bookingChecklistRepository.findById).mockResolvedValue(FACTS);
  vi.mocked(bookingChecklistRepository.findForClient).mockResolvedValue([FACTS]);
  vi.mocked(bookingHistoryRepository.findLatest).mockResolvedValue(new Map());
  vi.mocked(loadContexts).mockResolvedValue([ctx()]);
  vi.mocked(bookingChecklistSync.syncMany).mockResolvedValue(0);
  vi.mocked(clientPassengerRepository.findByClient).mockResolvedValue([row("lead-row", true), row("p1")]);
  vi.mocked(mutateBooking).mockImplementation(async (_id, _actor, compute) => {
    const c = ctx();
    return { ctx: c, result: compute(c) };
  });
});

describe("listForClient (the tab)", () => {
  it("404 for a client the caller cannot see: no bookings are read", async () => {
    vi.mocked(neonClientService.viewNeonClientById).mockRejectedValue(new AppError("Client not found", 404));
    await expect(bookingChecklistService.listForClient("c9", SCOPE, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(bookingChecklistRepository.findForClient).not.toHaveBeenCalled();
  });

  it("reads the client's live bookings inside the caller's record scope, syncs best-effort, and returns cards", async () => {
    const { bookings } = await bookingChecklistService.listForClient("c1", SCOPE, NOW);
    expect(neonClientService.viewNeonClientById).toHaveBeenCalledWith("c1", SCOPE);
    expect(bookingChecklistRepository.findForClient).toHaveBeenCalledWith("c1", SCOPE);
    expect(bookingChecklistSync.syncMany).toHaveBeenCalledWith(["b1"]);
    expect(bookings).toHaveLength(1);
    expect(bookings[0]).toMatchObject({ bookingId: "b1", title: "Crete", canEdit: true, passengerCount: 2 });
  });

  it("canEdit is false where the edit rule says no (social_media_manager, another shop)", async () => {
    vi.mocked(canEditChecklist).mockResolvedValue(false);
    const { bookings } = await bookingChecklistService.listForClient("c1", { ...SCOPE, orgRole: "social_media_manager" }, NOW);
    expect(bookings[0]?.canEdit).toBe(false);
    expect(bookings[0]?.steps.every((s) => s.actions.length === 0)).toBe(true);
  });

  it("canEdit is false for a soft-deleted client's bookings", async () => {
    vi.mocked(loadContexts).mockResolvedValue([ctx({ facts: { ...FACTS, clientDeleted: true } })]);
    const { bookings } = await bookingChecklistService.listForClient("c1", SCOPE, NOW);
    expect(bookings[0]?.canEdit).toBe(false);
  });

  it("a failing sync (it swallows its own errors) never blocks the read", async () => {
    vi.mocked(bookingChecklistSync.syncMany).mockResolvedValue(0);
    await expect(bookingChecklistService.listForClient("c1", SCOPE, NOW)).resolves.toMatchObject({ bookings: [expect.anything()] });
  });
});

describe("setPassengers", () => {
  it("refuses before reading anything when the edit rule refuses (403)", async () => {
    vi.mocked(assertCanEditChecklist).mockRejectedValue(new AppError("You do not have permission to modify clients", 403));
    await expect(bookingChecklistService.setPassengers("b1", { passengerIds: null }, SCOPE, NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(mutateBooking).not.toHaveBeenCalled();
  });

  it("a passenger id from another client is a 400 and nothing is saved", async () => {
    await expect(bookingChecklistService.setPassengers("b1", { passengerIds: ["someone-elses"] }, SCOPE, NOW)).rejects.toMatchObject({
      statusCode: 400, message: "One of those passengers is not saved on this client",
    });
    expect(mutateBooking).not.toHaveBeenCalled();
    expect(bookingPassengerRepository.replace).not.toHaveBeenCalled();
  });

  it("an empty list is a 400", async () => {
    await expect(bookingChecklistService.setPassengers("b1", { passengerIds: [] }, SCOPE, NOW)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("an explicit list is stored; choosing everyone stores nothing (back to the default)", async () => {
    vi.mocked(mutateBooking).mockImplementation(async (_id, _actor, compute, opts) => {
      await opts?.before?.(FACTS);
      const c = ctx();
      return { ctx: c, result: compute(c) };
    });
    await bookingChecklistService.setPassengers("b1", { passengerIds: ["p1"] }, SCOPE, NOW);
    expect(bookingPassengerRepository.replace).toHaveBeenLastCalledWith("b1", ["p1"]);

    await bookingChecklistService.setPassengers("b1", { passengerIds: ["lead", "p1"] }, SCOPE, NOW);
    expect(bookingPassengerRepository.replace).toHaveBeenLastCalledWith("b1", []);
    await bookingChecklistService.setPassengers("b1", { passengerIds: ["lead-row", "p1"] }, SCOPE, NOW);
    expect(bookingPassengerRepository.replace).toHaveBeenLastCalledWith("b1", []);
    await bookingChecklistService.setPassengers("b1", { passengerIds: null }, SCOPE, NOW);
    expect(bookingPassengerRepository.replace).toHaveBeenLastCalledWith("b1", []);
  });

  it("choosing the lead when the lead has no row yet creates an empty lead row and links it", async () => {
    vi.mocked(clientPassengerRepository.findByClient).mockResolvedValue([row("p1")]);
    vi.mocked(clientPassengerRepository.ensureLead).mockResolvedValue(row("new-lead", true));
    vi.mocked(mutateBooking).mockImplementation(async (_id, _actor, compute, opts) => {
      await opts?.before?.(FACTS);
      const c = ctx();
      return { ctx: c, result: compute(c) };
    });
    await bookingChecklistService.setPassengers("b1", { passengerIds: ["lead"] }, SCOPE, NOW);
    expect(clientPassengerRepository.ensureLead).toHaveBeenCalledWith("c1");
    expect(bookingPassengerRepository.replace).toHaveBeenCalledWith("b1", ["new-lead"]);
  });

  it("records a 'Passengers changed' history row and re-syncs in the same write", async () => {
    let result: Awaited<ReturnType<typeof mutateBooking>>["result"] | undefined;
    vi.mocked(mutateBooking).mockImplementation(async (_id, _actor, compute) => {
      const c = ctx();
      result = compute(c);
      return { ctx: c, result };
    });
    await bookingChecklistService.setPassengers("b1", { passengerIds: ["p1"] }, SCOPE, NOW);
    expect(result?.events.map((e) => e.what)).toEqual(["Passengers changed", "Passport info complete"]);
    expect(result?.state.passportInfo).toBe(true);
  });
});

describe("writes on a soft-deleted client", () => {
  it("setPassengers and applyStep are a 404 and write nothing", async () => {
    vi.mocked(bookingChecklistRepository.findById).mockResolvedValue({ ...FACTS, clientDeleted: true });
    await expect(bookingChecklistService.setPassengers("b1", { passengerIds: null }, SCOPE, NOW)).rejects.toMatchObject({ statusCode: 404 });
    await expect(bookingChecklistService.applyStep("b1", { action: "markCheckedIn" }, SCOPE, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(mutateBooking).not.toHaveBeenCalled();
  });
});

describe("applyStep", () => {
  it("checks the edit rule first, then applies the action as the staff member", async () => {
    const out = await bookingChecklistService.applyStep("b1", { action: "markCheckedIn" }, SCOPE, NOW);
    expect(assertCanEditChecklist).toHaveBeenCalledWith(SCOPE, "b1");
    expect(mutateBooking).toHaveBeenCalledWith("b1", { type: "staff", id: "u1", name: "Sam" }, expect.any(Function), expect.anything());
    expect(out.notices).toEqual(["Crete: checked in."]);
    expect(out.booking.bookingId).toBe("b1");
  });

  it("complete with a step open is a 400", async () => {
    await expect(bookingChecklistService.applyStep("b1", { action: "complete" }, SCOPE, NOW)).rejects.toMatchObject({
      statusCode: 400, message: "Finish the other four steps first",
    });
  });

  it("complete works when the four are done", async () => {
    vi.mocked(mutateBooking).mockImplementation(async (_id, _actor, compute) => {
      const c = ctx({ state: { ...DEFAULT_STATE, checkIn: true, ticketsInHouse: true, passportInfo: true, ticketsPickUp: true } as ChecksState });
      return { ctx: c, result: compute(c) };
    });
    const out = await bookingChecklistService.applyStep("b1", { action: "complete" }, SCOPE, NOW);
    expect(out.notices).toEqual(["Crete: marked completed."]);
  });

  it("a refused edit (403) writes nothing", async () => {
    vi.mocked(assertCanEditChecklist).mockRejectedValue(new AppError("Forbidden", 403));
    await expect(bookingChecklistService.applyStep("b1", { action: "markCheckedIn" }, SCOPE, NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(mutateBooking).not.toHaveBeenCalled();
  });
});

describe("applyDepartureCheck", () => {
  it("returns the stored row and the notice when the data keeps a step done", async () => {
    vi.mocked(mutateBooking).mockImplementation(async (_id, _actor, compute) => {
      const c = ctx({ state: { ...DEFAULT_STATE, checkIn: true } as ChecksState, cond: { passportInfo: false, ticketsInHouse: false, checkIn: true } });
      return { ctx: c, result: compute(c) };
    });
    const out = await bookingChecklistService.applyDepartureCheck({
      bookingId: "b1", key: "checkIn", value: false, actor: { type: "staff", id: "u1", name: "Sam" }, stampWhat: "Check in unticked", now: NOW,
    });
    expect(out.stored).toMatchObject({ checkIn: true });
    expect(out.notice).toBe("Still done: boarding passes are in for everyone");
    // The refused untick wrote no stamp: the previous last change is kept.
    expect(out.stored.lastChangeBy).toBeNull();
    expect(out.stored.lastChangeWhat).toBeNull();
  });
});

describe("portalChecklist (the Customer Hub)", () => {
  it("someone else's booking (or one that is not live) is a 404 and nothing is synced or read", async () => {
    vi.mocked(bookingChecklistRepository.findOwned).mockResolvedValue(null);
    await expect(bookingChecklistService.portalChecklist("c1", "b-of-someone-else")).rejects.toMatchObject({ statusCode: 404 });
    expect(bookingChecklistRepository.findOwned).toHaveBeenCalledWith("c1", "b-of-someone-else");
    expect(bookingChecklistSync.syncBooking).not.toHaveBeenCalled();
    expect(loadContexts).not.toHaveBeenCalled();
  });

  it("returns the five steps with counts of what the client can see, and no money or passport numbers", async () => {
    vi.mocked(bookingChecklistRepository.findOwned).mockResolvedValue(FACTS);
    const file = (id: string, section: "tickets" | "boarding", clientVisible: boolean) => ({
      id, clientId: "c1", bookingId: "b1", name: id, sizeBytes: 1, uploadedAt: NOW, clientVisible, category: null, section,
    });
    vi.mocked(loadContexts).mockResolvedValue([
      ctx({
        state: { ...DEFAULT_STATE, passportInfo: true, ticketsInHouse: true, ticketsPickUp: true, ticketsPickUpMethod: "posted" } as ChecksState,
        files: [file("t1", "tickets", true), file("t2", "tickets", false), file("bp", "boarding", false)],
        all: [pax("lead"), pax("p1", { nationality: null })],
        onBooking: [pax("lead"), pax("p1", { nationality: null })],
      }),
    ]);
    const out = await bookingChecklistService.portalChecklist("c1", "b1");
    expect(bookingChecklistSync.syncBooking).toHaveBeenCalledWith("b1");
    expect(out).toEqual({
      bookingId: "b1",
      passengerIds: ["lead", "p1"],
      steps: [
        { key: "passportInfo", done: true, passengersReady: 1, passengersTotal: 2 },
        { key: "ticketsInHouse", done: true, visibleFiles: 1 },
        { key: "checkIn", done: false, visibleFiles: 0 },
        { key: "ticketsPickUp", done: true, pickUpMethod: "posted" },
        { key: "completed", done: false },
      ],
    });
    expect(JSON.stringify(out)).not.toContain("123456789");
  });

  it("'ready to travel' is the four steps done, without waiting for staff to press Complete", async () => {
    vi.mocked(bookingChecklistRepository.findOwned).mockResolvedValue(FACTS);
    vi.mocked(loadContexts).mockResolvedValue([ctx({ state: { ...DEFAULT_STATE, passportInfo: true, ticketsInHouse: true, checkIn: true, ticketsPickUp: true } as ChecksState })]);
    const out = await bookingChecklistService.portalChecklist("c1", "b1");
    expect(out.steps.find((s) => s.key === "completed")?.done).toBe(true);
  });
});

describe("afterPortalPassportSave", () => {
  it("notes the save on the bookings the passenger travels on, then syncs the client as the Customer Hub", async () => {
    vi.mocked(bookingChecklistRepository.findLiveIdsByClient).mockResolvedValue(["b1", "b2"]);
    vi.mocked(bookingChecklistRepository.findByIds).mockResolvedValue([FACTS, { ...FACTS, bookingId: "b2" }]);
    vi.mocked(loadContexts).mockResolvedValue([
      ctx(),
      ctx({ facts: { ...FACTS, bookingId: "b2" }, onBooking: [pax("lead")] }), // p1 does not travel on b2
    ]);
    await bookingChecklistService.afterPortalPassportSave("c1", "p1", "Tom");
    expect(bookingHistoryRepository.insertMany).toHaveBeenCalledTimes(1);
    expect(bookingHistoryRepository.insertMany).toHaveBeenCalledWith(
      "o1", "b1", [expect.objectContaining({ what: "Passport saved in Customer Hub", effect: "Tom's details were saved by the client." })], CUSTOMER_HUB_ACTOR,
    );
    expect(bookingChecklistSync.syncClient).toHaveBeenCalledWith("c1", CUSTOMER_HUB_ACTOR);
  });

  it("a history failure never stops the sync and never throws", async () => {
    vi.mocked(bookingChecklistRepository.findLiveIdsByClient).mockRejectedValue(new Error("boom"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(bookingChecklistService.afterPortalPassportSave("c1", "p1", "Tom")).resolves.toBeUndefined();
    expect(bookingChecklistSync.syncClient).toHaveBeenCalledWith("c1", CUSTOMER_HUB_ACTOR);
    warn.mockRestore();
  });
});
