import { and, asc, eq, lte, sql } from "drizzle-orm";
import { db } from "../../../config/database";
import { booking as bookingTable, clientTable, deferredCustomerMessages, orgMessageSettings, transaction as transactionTable } from "@shared/schema";
import { liveBookingConds } from "../../../utils/live-booking";
import { isUndefinedTable } from "../auto-messages.repository";
import type { DueHeldRow, HeldDispatchPayload } from "./quiet-hours.types";

// Repository: database access for quiet hours (the agency switch, and the held-message table).

export class HeldTableUnavailableError extends Error {
  constructor() {
    super("deferred_customer_messages is not available");
    this.name = "HeldTableUnavailableError";
  }
}

export const quietHoursRepository = {
  /**
   * Is the agency's quiet-hours switch on? A missing table or row reads as off. Any other database error throws, and
   * the caller treats that as "send as before" (a broken settings read never holds or blocks anything).
   */
  async isEnabled(orgId: string): Promise<boolean> {
    try {
      const [row] = await db.select({ on: orgMessageSettings.quietHoursEnabled }).from(orgMessageSettings).where(eq(orgMessageSettings.orgId, orgId)).limit(1);
      return row?.on === true;
    } catch (err) {
      if (isUndefinedTable(err)) return false;
      throw err;
    }
  },

  /** A still-held row for the same agency, client, purpose and booking: a repeat of the same event must not be queued twice. */
  async findHeldDuplicate(payload: HeldDispatchPayload): Promise<{ id: string; releaseAt: Date } | null> {
    try {
      const [row] = await db
        .select({ id: deferredCustomerMessages.id, releaseAt: deferredCustomerMessages.releaseAt })
        .from(deferredCustomerMessages)
        .where(
          and(
            eq(deferredCustomerMessages.orgId, payload.orgId),
            eq(deferredCustomerMessages.clientId, payload.clientId),
            eq(deferredCustomerMessages.purpose, payload.purpose),
            eq(deferredCustomerMessages.status, "held"),
            sql`coalesce(${deferredCustomerMessages.payload} -> 'context' ->> 'bookingId', '') = ${payload.context.bookingId ?? ""}`,
            sql`coalesce(${deferredCustomerMessages.payload} -> 'context' ->> 'triggerDaysBefore', '') = ${payload.context.triggerDaysBefore === undefined ? "" : String(payload.context.triggerDaysBefore)}`,
          ),
        )
        .limit(1);
      return row ?? null;
    } catch (err) {
      if (isUndefinedTable(err)) throw new HeldTableUnavailableError();
      throw err;
    }
  },

  async insertHeld(payload: HeldDispatchPayload, releaseAt: Date): Promise<{ id: string }> {
    try {
      const [row] = await db
        .insert(deferredCustomerMessages)
        .values({ orgId: payload.orgId, clientId: payload.clientId, purpose: payload.purpose, payload: { ...payload }, releaseAt, status: "held" })
        .returning({ id: deferredCustomerMessages.id });
      if (!row) throw new Error("deferred_customer_messages insert returned no row");
      return row;
    } catch (err) {
      if (isUndefinedTable(err)) throw new HeldTableUnavailableError();
      throw err;
    }
  },

  /** Held rows whose release time has come, oldest first. A missing table reads as none. */
  async listDue(now: Date, limit: number): Promise<DueHeldRow[]> {
    try {
      return await db
        .select({
          id: deferredCustomerMessages.id,
          orgId: deferredCustomerMessages.orgId,
          clientId: deferredCustomerMessages.clientId,
          purpose: deferredCustomerMessages.purpose,
          payload: deferredCustomerMessages.payload,
          releaseAt: deferredCustomerMessages.releaseAt,
        })
        .from(deferredCustomerMessages)
        .where(and(eq(deferredCustomerMessages.status, "held"), lte(deferredCustomerMessages.releaseAt, now)))
        .orderBy(asc(deferredCustomerMessages.releaseAt), asc(deferredCustomerMessages.createdAt))
        .limit(limit);
    } catch (err) {
      if (isUndefinedTable(err)) return [];
      throw err;
    }
  },

  /**
   * held -> released | cancelled in ONE statement. Returns true only for the caller whose update changed the row, so a
   * row is processed at most once however many instances or runs race for it.
   */
  async transition(id: string, to: "released" | "cancelled"): Promise<boolean> {
    const rows = await db
      .update(deferredCustomerMessages)
      .set({ status: to })
      .where(and(eq(deferredCustomerMessages.id, id), eq(deferredCustomerMessages.status, "held")))
      .returning({ id: deferredCustomerMessages.id });
    return rows.length > 0;
  },

  /**
   * Does the message still make sense? The client is still this agency's, not deleted or merged away, and (when the
   * message is about a booking) that booking is still live and still belongs to the client. Opt-out, homeworker and
   * switch checks are NOT here: the normal dispatch path runs them again.
   */
  async stillQualifies(input: { orgId: string; clientId: string; bookingId?: string }): Promise<boolean> {
    const [client] = await db
      .select({ id: clientTable.id })
      .from(clientTable)
      .where(and(eq(clientTable.id, input.clientId), eq(clientTable.orgId, input.orgId), sql`${clientTable.deletedAt} is null`, sql`${clientTable.mergedIntoId} is null`))
      .limit(1);
    if (!client) return false;
    if (!input.bookingId) return true;
    const [row] = await db
      .select({ id: bookingTable.id })
      .from(bookingTable)
      .innerJoin(transactionTable, eq(bookingTable.transaction_id, transactionTable.id))
      .where(and(eq(bookingTable.id, input.bookingId), eq(transactionTable.client_id, input.clientId), ...liveBookingConds()))
      .limit(1);
    return Boolean(row);
  },
};
