import type {
  BookingChecklistCard,
  ChecklistMutationResponse,
  ChecklistStepActionBody,
  ClientBookingChecklistsResponse,
  SetBookingPassengersBody,
} from "@shared/booking-checklist";
import type { PortalBookingChecklist, PortalChecklistStep } from "@shared/portal-booking-checklist";
import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";
import { clientPassengerRepository } from "../client-passenger/client-passenger.repository";
import { departuresRepository } from "../departures/departures.repository";
import { neonClientService } from "../neon-client/neon-client.service";
import { canEditChecklist, assertCanEditChecklist } from "./booking-checklist.access";
import {
  applyDepartureCheck,
  applyStepAction,
  applySync,
  buildCard,
  cardTitle,
  fourStepsDone,
  gapsOf,
  orderCards,
  passengersChangedHistory,
  passportSavedHistory,
  todayYmd,
} from "./booking-checklist.math";
import { bookingChecklistRepository } from "./booking-checklist.repository";
import { bookingHistoryRepository } from "./booking-history.repository";
import { bookingPassengerRepository } from "./booking-passenger.repository";
import { CUSTOMER_HUB_ACTOR, type BookingFacts, type ChecklistActor, type ChecksState } from "./booking-checklist.types";
import { bookingChecklistSync, loadContexts, mutateBooking, staffActor, type BookingContext } from "./booking-checklist-sync.service";
import type { DepartureCheckKey, StoredChecks } from "../departures/departures.types";

async function cardsFor(facts: BookingFacts[], scope: Scope, now: Date): Promise<BookingChecklistCard[]> {
  const contexts = await loadContexts(facts);
  const history = await bookingHistoryRepository.findLatest(facts.map((f) => f.bookingId));
  const today = todayYmd(now);
  const cards = await Promise.all(
    contexts.map(async (ctx) =>
      buildCard({
        facts: ctx.facts,
        state: ctx.state,
        all: ctx.all,
        onBookingIds: new Set(ctx.onBooking.map((p) => p.id)),
        explicit: ctx.explicit,
        files: ctx.files,
        history: history.get(ctx.facts.bookingId) ?? [],
        canEdit: !ctx.facts.clientDeleted && (await canEditChecklist(scope, ctx.facts.bookingId)),
        today,
      }),
    ),
  );
  return orderCards(cards, today);
}

async function loadFactsForWrite(bookingId: string): Promise<BookingFacts> {
  const facts = await bookingChecklistRepository.findById(bookingId);
  // A soft-deleted client reads as unknown: nothing on its bookings may be changed.
  if (!facts || facts.clientDeleted) throw new AppError("Booking not found", 404);
  return facts;
}

function visibleCount(ctx: BookingContext, section: "tickets" | "boarding"): number {
  return ctx.files.filter((f) => f.section === section && f.clientVisible).length;
}

function portalSteps(ctx: BookingContext): PortalChecklistStep[] {
  const s: ChecksState = ctx.state;
  const total = ctx.onBooking.length;
  const ready = ctx.onBooking.filter((p) => gapsOf(p, ctx.returnDate).length === 0).length;
  return [
    { key: "passportInfo", done: s.passportInfo, passengersReady: ready, passengersTotal: total },
    { key: "ticketsInHouse", done: s.ticketsInHouse, visibleFiles: visibleCount(ctx, "tickets") },
    { key: "checkIn", done: s.checkIn, visibleFiles: visibleCount(ctx, "boarding") },
    { key: "ticketsPickUp", done: s.ticketsPickUp, pickUpMethod: s.ticketsPickUpMethod },
    // "Ready to travel" for the customer: the four steps are done (no need to wait for staff to press Complete).
    { key: "completed", done: fourStepsDone(s) || s.completed },
  ];
}

export const bookingChecklistService = {
  /** The staff Bookings tab: the client's live bookings inside the caller's record scope. */
  async listForClient(clientId: string, scope: Scope, now: Date = new Date()): Promise<ClientBookingChecklistsResponse> {
    // Same client visibility as the client page (404 when not visible, soft-deleted readable by admins).
    await neonClientService.viewNeonClientById(clientId, scope);
    const facts = await bookingChecklistRepository.findForClient(clientId, scope);
    // Best effort: a failing sync never fails the read (the sync functions swallow their own errors).
    await bookingChecklistSync.syncMany(facts.map((f) => f.bookingId));
    return { bookings: await cardsFor(facts, scope, now) };
  },

  /** Choose which saved passengers travel on the booking (null = everyone saved on the client). */
  async setPassengers(bookingId: string, body: SetBookingPassengersBody, scope: Scope, now: Date = new Date()): Promise<ChecklistMutationResponse> {
    await assertCanEditChecklist(scope, bookingId);
    const facts = await loadFactsForWrite(bookingId);
    const rows = await clientPassengerRepository.findByClient(facts.clientId);
    const leadRow = rows.find((r) => r.isLead) ?? null;
    const savedIds = new Set(rows.map((r) => r.id));

    const wanted = body.passengerIds === null ? null : Array.from(new Set(body.passengerIds));
    if (wanted !== null) {
      if (wanted.length === 0) throw new AppError("Choose at least one passenger", 400);
      // Every id must be this client's own saved passenger ("lead" is the client themself).
      if (wanted.some((id) => id !== "lead" && !savedIds.has(id))) throw new AppError("One of those passengers is not saved on this client", 400);
    }
    // The lead can be named by "lead" or by the lead row's id: one canonical form for comparing.
    const canonical = (id: string): string => (leadRow && id === leadRow.id ? "lead" : id);
    const everyone = new Set(["lead", ...rows.filter((r) => !r.isLead).map((r) => r.id)]);
    const chosen = wanted === null ? null : new Set(wanted.map(canonical));
    const isEveryone = chosen === null || (chosen.size === everyone.size && [...everyone].every((id) => chosen.has(id)));

    const actor = await staffActor(scope);
    const outcome = await mutateBooking(
      bookingId,
      actor,
      (ctx) => {
        const sync = applySync(ctx.state, ctx.cond);
        return { ...sync, events: [passengersChangedHistory(ctx.onBooking.length), ...sync.events] };
      },
      {
        now,
        before: async (f) => {
          if (isEveryone || chosen === null) {
            await bookingPassengerRepository.replace(f.bookingId, []);
            return;
          }
          const ids: string[] = [];
          for (const id of chosen) {
            if (id === "lead") ids.push((leadRow ?? (await clientPassengerRepository.ensureLead(f.clientId))).id);
            else ids.push(id);
          }
          await bookingPassengerRepository.replace(f.bookingId, ids);
        },
      },
    );
    return this.mutationResponse(outcome.ctx.facts, scope, now, [`${cardTitle(outcome.ctx.facts)}: passengers updated.`]);
  },

  /** A tab action (check in, pick-up, complete, undo ...). */
  async applyStep(bookingId: string, body: ChecklistStepActionBody, scope: Scope, now: Date = new Date()): Promise<ChecklistMutationResponse> {
    await assertCanEditChecklist(scope, bookingId);
    await loadFactsForWrite(bookingId);
    const actor = await staffActor(scope);
    const outcome = await mutateBooking(
      bookingId,
      actor,
      (ctx) =>
        applyStepAction(
          ctx.state,
          body,
          ctx.cond,
          { method: null, by: actor.id, byName: actor.name, at: now },
          cardTitle(ctx.facts),
        ),
      { now, fallbackWhat: null },
    );
    return this.mutationResponse(outcome.ctx.facts, scope, now, outcome.result.notices);
  },

  /**
   * A tick or untick of one of the five Departures checks. The caller (departures service) has already proved the
   * booking is in its scope. Returns the stored row and, when the data keeps a step done, a plain-sentence notice.
   */
  async applyDepartureCheck(input: {
    bookingId: string;
    key: Exclude<DepartureCheckKey, "fullyPaid">;
    value: boolean;
    actor: ChecklistActor;
    stampWhat: string;
    now: Date;
  }): Promise<{ stored: StoredChecks; notice?: string }> {
    const { actor, now } = input;
    const outcome = await mutateBooking(
      input.bookingId,
      actor,
      (ctx) => applyDepartureCheck(ctx.state, input.key, input.value, ctx.cond, { method: null, by: actor.id, byName: actor.name, at: now }),
      { now, fallbackWhat: input.stampWhat },
    );
    const s = outcome.result.state;
    const eventsText = outcome.result.events.map((e) => e.what).join("; ");
    const notice = outcome.result.notices[0];
    // A refused untick wrote no stamp: keep showing the previous last change.
    const unstamped = notice !== undefined && eventsText === "";
    const prev = outcome.ctx.state;
    const stored: StoredChecks = {
      checkIn: s.checkIn,
      ticketsInHouse: s.ticketsInHouse,
      passportInfo: s.passportInfo,
      ticketsPickUp: s.ticketsPickUp,
      completed: s.completed,
      fullyPaid: s.fullyPaid,
      lastChangeBy: unstamped ? prev.lastChangeBy : actor.id,
      lastChangeByName: unstamped ? prev.lastChangeByName : actor.name,
      lastChangeAt: unstamped ? prev.lastChangeAt : now,
      lastChangeWhat: unstamped ? prev.lastChangeWhat : eventsText || input.stampWhat,
    };
    return notice ? { stored, notice } : { stored };
  },

  async mutationResponse(facts: BookingFacts, scope: Scope, now: Date, notices: string[]): Promise<ChecklistMutationResponse> {
    const fresh = (await bookingChecklistRepository.findById(facts.bookingId)) ?? facts;
    const [card] = await cardsFor([fresh], scope, now);
    if (!card) throw new AppError("Booking not found", 404);
    return { booking: card, notices };
  },

  /** The Customer Hub checklist for the signed-in client's own live booking (404 for anyone else's). */
  async portalChecklist(clientId: string, bookingId: string): Promise<PortalBookingChecklist> {
    const facts = await bookingChecklistRepository.findOwned(clientId, bookingId);
    if (!facts) throw new AppError("Booking not found", 404);
    await bookingChecklistSync.syncBooking(bookingId);
    const [ctx] = await loadContexts([facts]);
    if (!ctx) throw new AppError("Booking not found", 404);
    return { bookingId, steps: portalSteps(ctx), passengerIds: ctx.onBooking.map((p) => p.id) };
  },

  /** After the customer saved a passport: note it on every booking the passenger travels on, then sync the client. */
  async afterPortalPassportSave(clientId: string, passengerId: string, firstName: string): Promise<void> {
    try {
      const ids = await bookingChecklistRepository.findLiveIdsByClient(clientId);
      const facts = await bookingChecklistRepository.findByIds(ids);
      const contexts = await loadContexts(facts);
      for (const ctx of contexts) {
        if (!ctx.onBooking.some((p) => p.id === passengerId || (p.isLead && passengerId === "lead"))) continue;
        await bookingHistoryRepository.insertMany(ctx.facts.orgId, ctx.facts.bookingId, [passportSavedHistory(firstName)], CUSTOMER_HUB_ACTOR);
      }
    } catch (err) {
      console.warn("[booking-checklist] passport history failed:", err instanceof Error ? err.message : "error");
    }
    await bookingChecklistSync.syncClient(clientId, CUSTOMER_HUB_ACTOR);
  },

  staffActor,
  syncBooking: bookingChecklistSync.syncBooking,
  syncClient: bookingChecklistSync.syncClient,
  syncMany: bookingChecklistSync.syncMany,
};
