import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "../../config/database";
import { booking, bookingBalanceState, bookingDepartureChecks, clientTable, org_tour_operator, tour_operator, transaction } from "@shared/schema";
import { liveBookingConds } from "../../utils/live-booking";
import { bookingMoneyOnce, effectiveDueDateExpr, legacyTickExpr, owingOf, paidInFullOf, ymdText } from "../balances/balances.sql";
import { buildTransactionScopeConds } from "../../utils/scope-conditions";
import type { Scope } from "../../utils/scope";
import { destinationExpr } from "../departures/departures.sql";
import type { BookingFacts } from "./booking-checklist.types";

/** The fact columns over money computed once per row: the query must join `money.join` (see bookingMoneyOnce). */
const factColumns = (money: ReturnType<typeof bookingMoneyOnce>) => ({
  bookingId: booking.id,
  transactionId: transaction.id,
  clientId: clientTable.id,
  orgId: clientTable.orgId,
  title: booking.title,
  destination: destinationExpr(),
  reference: booking.hays_ref,
  travelDate: booking.travel_date,
  nights: booking.num_of_nights,
  adult: booking.adult,
  child: booking.child,
  infant: booking.infant,
  operatorName: tour_operator.name,
  effectiveDue: ymdText(effectiveDueDateExpr()),
  paidInFull: paidInFullOf(money.total, money.paid, legacyTickExpr()),
  owing: owingOf(money.total, money.paid, legacyTickExpr()),
  clientTitle: clientTable.title,
  clientFirstName: clientTable.firstName,
  clientSurname: clientTable.surename,
  clientDob: clientTable.DOB,
  clientDeleted: sql<boolean>`(${clientTable.deletedAt} IS NOT NULL)`,
});

/** Reads of a booking's own facts for the checklist. Money columns are never selected. */
export const bookingChecklistRepository = {
  /**
   * Live bookings (shared live-booking rule) matching `where`. Joins client for the organisation and operator
   * weeks for the balance date. Callers add the scope.
   */
  async findFacts(where: SQL[]): Promise<BookingFacts[]> {
    const money = bookingMoneyOnce();
    const rows = await db
      .select(factColumns(money))
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .leftJoin(tour_operator, eq(tour_operator.id, booking.main_tour_operator_id))
      .leftJoin(bookingDepartureChecks, eq(bookingDepartureChecks.bookingId, booking.id))
      .leftJoin(bookingBalanceState, eq(bookingBalanceState.bookingId, booking.id))
      .leftJoin(
        org_tour_operator,
        and(eq(org_tour_operator.tour_operator_id, booking.main_tour_operator_id), eq(org_tour_operator.org_id, clientTable.orgId)),
      )
      .leftJoin(money.join, sql`true`)
      .where(and(...liveBookingConds(), ...where));
    return rows.map((r) => ({ ...r, orgId: r.orgId ?? "", nights: r.nights ?? 0, adult: r.adult ?? 0, child: r.child ?? 0, infant: r.infant ?? 0 }));
  },

  /**
   * Live bookings of one client inside the caller's deal scope: the same rule as the client page's own deals list
   * (agents and branch managers see only their own shop's deals).
   */
  async findForClient(clientId: string, scope: Scope): Promise<BookingFacts[]> {
    return bookingChecklistRepository.findFacts([eq(transaction.client_id, clientId), ...buildTransactionScopeConds(scope)]);
  },

  /** One live booking by id (the caller has already passed the booking access check). */
  async findById(bookingId: string): Promise<BookingFacts | null> {
    const [row] = await bookingChecklistRepository.findFacts([eq(booking.id, bookingId)]);
    return row ?? null;
  },

  async findByIds(bookingIds: string[]): Promise<BookingFacts[]> {
    if (bookingIds.length === 0) return [];
    return bookingChecklistRepository.findFacts([inArray(booking.id, bookingIds)]);
  },

  /** A live booking that belongs to THIS client (the Customer Hub's own booking), or null. */
  async findOwned(clientId: string, bookingId: string): Promise<BookingFacts | null> {
    const [row] = await bookingChecklistRepository.findFacts([eq(booking.id, bookingId), eq(transaction.client_id, clientId), isNull(clientTable.deletedAt)]);
    return row ?? null;
  },

  /** Ids of every live booking of a client (no scope: used by system-side syncs only). */
  async findLiveIdsByClient(clientId: string): Promise<string[]> {
    const rows = await db
      .select({ id: booking.id })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .where(and(...liveBookingConds(), eq(transaction.client_id, clientId)));
    return rows.map((r) => r.id);
  },

  /** Live booking id of the deal (convert / create): the booking belongs to one transaction. */
  async findLiveIdByTransaction(transactionId: string): Promise<string | null> {
    const [row] = await db
      .select({ id: booking.id })
      .from(booking)
      .innerJoin(transaction, eq(booking.transaction_id, transaction.id))
      .where(and(...liveBookingConds(), eq(booking.transaction_id, transactionId)))
      .limit(1);
    return row?.id ?? null;
  },
};

