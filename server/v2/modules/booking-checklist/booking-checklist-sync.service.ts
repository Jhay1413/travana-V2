// Keeps booking_departure_checks in step with the data: passengers, uploaded files, who travels. Every other module
// that changes that data calls the three sync functions here (they never throw: a sync problem must not fail the
// read or the save that triggered it). This file only uses repositories, so any module may import it without a cycle.
import { sectionForCategory } from "@shared/booking-documents";
import type { ClientPassengerRow } from "@shared/schema";
import { withDbTransaction } from "../../config/database";
import { AppError } from "../../utils/error-handler";
import { clientFileRepository } from "../client/client-file.repository";
import { clientPassengerRepository } from "../client-passenger/client-passenger.repository";
import { departuresRepository } from "../departures/departures.repository";
import type { CheckStamp } from "../departures/departures.types";
import {
  DEFAULT_STATE,
  applySync,
  deriveConditions,
  diffState,
  resolveOnBooking,
  returnDateOf,
  stampText,
  syncChanges,
  type WriteResult,
} from "./booking-checklist.math";
import { bookingChecklistRepository } from "./booking-checklist.repository";
import { bookingHistoryRepository } from "./booking-history.repository";
import { bookingPassengerRepository } from "./booking-passenger.repository";
import {
  SYSTEM_ACTOR,
  type BookingFacts,
  type BookingFileFact,
  type ChecklistActor,
  type ChecksState,
  type Conditions,
  type HistoryDraft,
  type PassengerFact,
} from "./booking-checklist.types";

/** Everything the rules need about one booking, read together. */
export interface BookingContext {
  facts: BookingFacts;
  state: ChecksState;
  all: PassengerFact[];
  onBooking: PassengerFact[];
  explicit: boolean;
  files: BookingFileFact[];
  returnDate: string;
  cond: Conditions;
}

function personName(first: string, surname: string): string {
  return `${first} ${surname}`.trim();
}

/** The client's saved passengers as the rules see them: the lead first (built from the client record), then the rest. */
export function toPassengerFacts(
  client: { firstName: string; surname: string; dob: string | null },
  rows: ClientPassengerRow[],
): PassengerFact[] {
  const leadRow = rows.find((r) => r.isLead) ?? null;
  const lead: PassengerFact = {
    id: leadRow?.id ?? "lead",
    isLead: true,
    name: personName(client.firstName, client.surname) || "Lead passenger",
    dateOfBirth: client.dob,
    passportNumber: leadRow?.passportNumber ?? null,
    passportExpiry: leadRow?.passportExpiry ?? null,
    passportNonUk: leadRow?.passportNonUk ?? false,
    nationality: leadRow?.nationality ?? null,
  };
  const others = rows
    .filter((r) => !r.isLead)
    .map<PassengerFact>((r) => ({
      id: r.id,
      isLead: false,
      name: personName(r.firstName, r.surname) || "Passenger",
      dateOfBirth: r.dateOfBirth,
      passportNumber: r.passportNumber,
      passportExpiry: r.passportExpiry,
      passportNonUk: r.passportNonUk,
      nationality: r.nationality ?? null,
    }));
  return [lead, ...others];
}

/** Reads state, passengers, links and files for these bookings in batches and builds one context each. */
export async function loadContexts(facts: BookingFacts[], states?: Map<string, ChecksState>): Promise<BookingContext[]> {
  if (facts.length === 0) return [];
  const ids = facts.map((f) => f.bookingId);
  const [stored, links, fileRows] = await Promise.all([
    states ? Promise.resolve(states) : departuresRepository.findStates(ids),
    bookingPassengerRepository.findLinks(ids),
    clientFileRepository.findByBookingIds(ids),
  ]);

  const clientIds = Array.from(new Set(facts.map((f) => f.clientId)));
  const passengersByClient = new Map<string, PassengerFact[]>();
  const rowsByClient = await clientPassengerRepository.findByClients(clientIds);
  for (const clientId of clientIds) {
    const sample = facts.find((f) => f.clientId === clientId) as BookingFacts;
    const rows = rowsByClient.get(clientId) ?? [];
    passengersByClient.set(clientId, toPassengerFacts({ firstName: sample.clientFirstName, surname: sample.clientSurname, dob: sample.clientDob }, rows));
  }

  const clientOfBooking = new Map(facts.map((f) => [f.bookingId.toLowerCase(), f.clientId.toLowerCase()]));
  const filesByBooking = new Map<string, BookingFileFact[]>();
  for (const f of fileRows) {
    const bookingId = (f.allocationId ?? "").trim().toLowerCase();
    // A file only counts for a booking when it sits on that booking's own client.
    if (clientOfBooking.get(bookingId) !== f.clientId.toLowerCase()) continue;
    const list = filesByBooking.get(bookingId) ?? [];
    list.push({
      id: f.id,
      clientId: f.clientId,
      bookingId,
      name: (f.title ?? "").trim() || f.originalName,
      sizeBytes: f.size,
      uploadedAt: f.createdAt,
      clientVisible: f.clientVisible,
      category: f.category,
      section: sectionForCategory(f.category),
    });
    filesByBooking.set(bookingId, list);
  }

  return facts.map((fact) => {
    const all = passengersByClient.get(fact.clientId) ?? [];
    const { onBooking, explicit } = resolveOnBooking(all, links.get(fact.bookingId) ?? []);
    const files = filesByBooking.get(fact.bookingId.toLowerCase()) ?? [];
    const returnDate = returnDateOf(fact.travelDate, fact.nights);
    const cond = deriveConditions({
      onBooking,
      returnDate,
      ticketFiles: files.filter((f) => f.section === "tickets").length,
      boardingFiles: files.filter((f) => f.section === "boarding").length,
    });
    return { facts: fact, state: stored.get(fact.bookingId) ?? DEFAULT_STATE, all, onBooking, explicit, files, returnDate, cond };
  });
}

function stampFor(actor: ChecklistActor, events: HistoryDraft[], fallbackWhat: string | null, at: Date): CheckStamp | null {
  const what = events.length > 0 ? stampText(events) : fallbackWhat;
  if (!what) return null;
  return { by: actor.type === "staff" ? actor.id : null, byName: actor.name, at, what };
}

export interface MutationOutcome {
  ctx: BookingContext;
  result: WriteResult;
}

/**
 * ONE transaction for one booking: make sure the checks row exists, lock it, read the data under the lock, let
 * `compute` decide the new state, write only what changed (with the "last change" stamp) and add the history rows.
 * `before` runs after the lock and before the data is read (the passenger list uses it to save the new list).
 */
export async function mutateBooking(
  bookingId: string,
  actor: ChecklistActor,
  compute: (ctx: BookingContext) => WriteResult,
  opts: { before?: (facts: BookingFacts) => Promise<void>; fallbackWhat?: string | null; extraEvents?: HistoryDraft[]; now?: Date } = {},
): Promise<MutationOutcome> {
  return withDbTransaction(async () => {
    const facts = await bookingChecklistRepository.findById(bookingId);
    // A client with no organisation (legacy data) has no checklist row to keep: nothing to write.
    if (!facts || !facts.orgId) throw new AppError("Booking not found", 404);
    const locked = await departuresRepository.lockState(facts.orgId, bookingId);
    if (opts.before) await opts.before(facts);
    const [ctx] = await loadContexts([facts], new Map([[bookingId, locked]]));
    if (!ctx) throw new AppError("Booking not found", 404);
    const result = compute(ctx);
    const events = [...(opts.extraEvents ?? []), ...result.events];
    const patch = diffState(ctx.state, result.state);
    // A refused untick (the data still says done) changed nothing: no "unticked" stamp on Departures.
    const fallbackWhat = result.notices.length > 0 ? null : (opts.fallbackWhat ?? null);
    const stamp = stampFor(actor, events, fallbackWhat, opts.now ?? new Date());
    if (Object.keys(patch).length > 0 || stamp) await departuresRepository.writeState(bookingId, patch, stamp);
    await bookingHistoryRepository.insertMany(facts.orgId, bookingId, events, actor);
    return { ctx, result: { ...result, events } };
  });
}

async function syncOne(facts: BookingFacts, actor: ChecklistActor): Promise<boolean> {
  await mutateBooking(facts.bookingId, actor, (ctx) => applySync(ctx.state, ctx.cond));
  return true;
}

async function syncFacts(facts: BookingFacts[], actor: ChecklistActor): Promise<number> {
  const contexts = await loadContexts(facts);
  let changed = 0;
  for (const ctx of contexts) {
    if (!ctx.facts.orgId || !syncChanges(ctx.state, ctx.cond)) continue;
    try {
      await syncOne(ctx.facts, actor);
      changed++;
    } catch (err) {
      console.warn("[booking-checklist] sync failed:", err instanceof Error ? err.message : "error");
    }
  }
  return changed;
}

/**
 * The write side of "derived": brings the stored ticks in line with the data for these bookings. Never throws.
 * Returns how many bookings changed.
 */
export const bookingChecklistSync = {
  async syncMany(bookingIds: string[], actor: ChecklistActor = SYSTEM_ACTOR): Promise<number> {
    try {
      const facts = await bookingChecklistRepository.findByIds(Array.from(new Set(bookingIds)));
      return await syncFacts(facts, actor);
    } catch (err) {
      console.warn("[booking-checklist] syncMany failed:", err instanceof Error ? err.message : "error");
      return 0;
    }
  },

  async syncBooking(bookingId: string, actor: ChecklistActor = SYSTEM_ACTOR): Promise<number> {
    return bookingChecklistSync.syncMany([bookingId], actor);
  },

  /** Every live booking of the client (a passenger, passport, name or date-of-birth change can affect all of them). */
  async syncClient(clientId: string, actor: ChecklistActor = SYSTEM_ACTOR): Promise<number> {
    try {
      const ids = await bookingChecklistRepository.findLiveIdsByClient(clientId);
      return await bookingChecklistSync.syncMany(ids, actor);
    } catch (err) {
      console.warn("[booking-checklist] syncClient failed:", err instanceof Error ? err.message : "error");
      return 0;
    }
  },

  /** Sync the booking that sits on this deal (booking created / converted). */
  async syncTransaction(transactionId: string, actor: ChecklistActor = SYSTEM_ACTOR): Promise<number> {
    try {
      const id = await bookingChecklistRepository.findLiveIdByTransaction(transactionId);
      return id ? await bookingChecklistSync.syncMany([id], actor) : 0;
    } catch (err) {
      console.warn("[booking-checklist] syncTransaction failed:", err instanceof Error ? err.message : "error");
      return 0;
    }
  },

  /** Writes history rows to a booking (never throws). */
  async recordHistory(bookingId: string, drafts: HistoryDraft[], actor: ChecklistActor): Promise<void> {
    try {
      const facts = await bookingChecklistRepository.findById(bookingId);
      if (!facts) return;
      await bookingHistoryRepository.insertMany(facts.orgId, bookingId, drafts, actor);
    } catch (err) {
      console.warn("[booking-checklist] history write failed:", err instanceof Error ? err.message : "error");
    }
  },
};

/** The acting staff member for history and stamps (name looked up; never throws). */
export async function staffActor(scope: { userId: string | null }): Promise<ChecklistActor> {
  const name = scope.userId ? await departuresRepository.findUserName(scope.userId).catch(() => null) : null;
  return { type: "staff", id: scope.userId, name };
}
