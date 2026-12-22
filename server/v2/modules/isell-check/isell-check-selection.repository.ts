import { and, eq, gte, or, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { booking, bookingBalanceState, clientTable, org_tour_operator, organization, transaction } from "@shared/schema";
import { liveBookingConds } from "../../utils/live-booking";
import { effectiveDueDateExpr, ymdText } from "../balances/balances.sql";
import { orgNotBillingLockedCond, orgPlanAllowsIsellCond, orgReaderCond } from "./isell-check-grok-enabled.repository";
import { PRE_BALANCE_DAYS, afterBookingWindowEnd, afterBookingWindowStart } from "./isell-check.schedule";
import type { CheckCandidate } from "./isell-check.types";

// Which bookings might need a check today. This is only the SQL pre-filter (so a big agency does not load every booking);
// the exact date rules are applied again, in TypeScript, by isell-check.schedule.ts.
//
// Live = the one shared definition (active, not LOST, real deal). Not departed = travel_date on or after the London
// day. Active agency = organization.is_active. The due date is THE balances rule: a moved date, else travel date minus
// the operator's balance-due weeks (balances.sql.ts), not a copy of it.

/** The London calendar date a booking was made. */
const createdOnExpr = sql`((${booking.date_created}) AT TIME ZONE 'Europe/London')::date`;

export const isellCheckSelectionRepository = {
  async listCandidates(today: string): Promise<CheckCandidate[]> {
    const dueExpr = effectiveDueDateExpr();
    const rows = await db
      .select({
        orgId: clientTable.orgId,
        bookingId: booking.id,
        haysRef: booking.hays_ref,
        createdOn: sql<string | null>`to_char(${createdOnExpr}, 'YYYY-MM-DD')`,
        effectiveDue: ymdText(dueExpr),
      })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .innerJoin(organization, eq(organization.id, clientTable.orgId))
      .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
      .leftJoin(org_tour_operator, and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, clientTable.orgId)))
      .where(
        and(
          eq(organization.isActive, true),
          // Only agencies Travana's own iSell reader reads (connected, or paused: their requests wait), on a plan that has the iSell check.
          // An agency still on a Grok Bot is not asked until a login passes Test login.
          orgReaderCond(clientTable.orgId, ["connected", "awaiting_confirm", "paused"]),
          orgPlanAllowsIsellCond(clientTable.orgId),
          // And none that billing has locked (checks resume on unlock).
          orgNotBillingLockedCond(clientTable.orgId),
          ...liveBookingConds(),
          gte(booking.travel_date, today),
          or(
            and(
              sql`${booking.date_created} IS NOT NULL`,
              sql`${createdOnExpr} >= ${afterBookingWindowStart(today)}::date`,
              sql`${createdOnExpr} <= ${afterBookingWindowEnd(today)}::date`,
            ),
            and(sql`(${dueExpr})::date - ${sql.raw(String(PRE_BALANCE_DAYS))} <= ${today}::date`, sql`(${dueExpr})::date > ${today}::date`),
          ),
        ),
      );
    return rows.map((r) => ({
      orgId: r.orgId,
      bookingId: r.bookingId,
      haysRef: r.haysRef,
      createdOn: r.createdOn,
      effectiveDue: r.effectiveDue,
    }));
  },
};
