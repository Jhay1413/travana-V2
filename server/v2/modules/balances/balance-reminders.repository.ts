import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { bookingBalanceReminders } from "@shared/schema";
import { penceToDecimal } from "./balances.math";
import type { ReminderRecord } from "./balances.types";

/** A reminder stage being reserved under the booking's lock, before anything is sent. */
export interface NewReservation {
  orgId: string;
  bookingId: string;
  clientId: string;
  stage: 1 | 2 | 3;
  cycle: number;
  batchId: string | null;
  amountPence: number;
  dueDate: string;
  userId: string | null;
  userName: string | null;
}

/** How a reserved press ended. */
export interface ReminderOutcomeRow {
  channel: "whatsapp" | "sms" | "wa_link";
  status: "sent" | "not_sent" | "fallback";
  reason: string | null;
}

/** Statuses that hold a stage: the unique index covers exactly these. */
const HOLDING = ["pending", "sent", "fallback"] as const;

/** Reads and writes of booking_balance_reminders. Always bounded by the organisation and the booking. */
export const balanceRemindersRepository = {
  /** The reminders that went out (sent or handed over) for these bookings, oldest first; the caller picks the current cycle. */
  async listSent(orgId: string, bookingIds: string[]): Promise<ReminderRecord[]> {
    if (bookingIds.length === 0) return [];
    const rows = await db
      .select()
      .from(bookingBalanceReminders)
      .where(
        and(
          eq(bookingBalanceReminders.orgId, orgId),
          inArray(bookingBalanceReminders.bookingId, bookingIds),
          inArray(bookingBalanceReminders.status, ["sent", "fallback"]),
        ),
      )
      .orderBy(asc(bookingBalanceReminders.createdAt), asc(bookingBalanceReminders.id));
    return rows.map((r) => ({
      bookingId: r.bookingId,
      stage: r.stage as 1 | 2 | 3,
      cycle: r.cycle,
      channel: r.channel,
      status: r.status,
      sentByName: r.sentByName,
      createdAt: r.createdAt,
    }));
  },

  /**
   * Reserves the stage (status pending). The unique index refuses a second holder of the same (booking, cycle, stage), so
   * two presses can never both go: that reads as null. Call it inside the booking's lock.
   */
  async reserve(r: NewReservation): Promise<string | null> {
    const inserted = await db
      .insert(bookingBalanceReminders)
      .values({
        orgId: r.orgId,
        bookingId: r.bookingId,
        clientId: r.clientId,
        stage: r.stage,
        cycle: r.cycle,
        channel: "whatsapp",
        status: "pending",
        batchId: r.batchId,
        amountDue: penceToDecimal(r.amountPence),
        dueDate: r.dueDate,
        sentBy: r.userId,
        sentByName: r.userName,
      })
      .onConflictDoNothing()
      .returning({ id: bookingBalanceReminders.id });
    return inserted[0]?.id ?? null;
  },

  /** Writes how the reserved press ended. not_sent frees the stage (the index no longer covers it). */
  async settle(orgId: string, id: string, outcome: ReminderOutcomeRow): Promise<void> {
    await db
      .update(bookingBalanceReminders)
      .set({ channel: outcome.channel, status: outcome.status, reason: outcome.reason })
      .where(and(eq(bookingBalanceReminders.id, id), eq(bookingBalanceReminders.orgId, orgId)));
  },

  /**
   * A reservation that never settled (the server stopped mid-send) would hold its stage forever: after `olderThan` it
   * is released as not sent. Call it inside the booking's lock, before reserving.
   */
  async releaseAbandoned(orgId: string, bookingId: string, olderThan: Date): Promise<void> {
    await db
      .update(bookingBalanceReminders)
      .set({ status: "not_sent", reason: "abandoned" })
      .where(
        and(
          eq(bookingBalanceReminders.orgId, orgId),
          eq(bookingBalanceReminders.bookingId, bookingId),
          eq(bookingBalanceReminders.status, "pending"),
          lt(bookingBalanceReminders.createdAt, olderThan),
        ),
      );
  },

  /** Stages held in this cycle (pending, sent or handed over), read with the booking's lock held. */
  async countHeldInCycle(orgId: string, bookingId: string, cycle: number): Promise<number> {
    const [row] = await db
      .select({ n: sql<number>`COUNT(*)::int` })
      .from(bookingBalanceReminders)
      .where(
        and(
          eq(bookingBalanceReminders.orgId, orgId),
          eq(bookingBalanceReminders.bookingId, bookingId),
          eq(bookingBalanceReminders.cycle, cycle),
          inArray(bookingBalanceReminders.status, [...HOLDING]),
        ),
      );
    return Number(row?.n ?? 0);
  },
};
