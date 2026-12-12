import { and, eq, gte, lt, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { booking, bookingDepartureChecks, clientTable, org_tour_operator, tour_operator } from "@shared/schema";
import { escapeLike } from "../../utils/escape-like";
import { bookingDealScopeConds } from "../agent-profile/agent-profile.sql";
import { DEFAULT_BALANCE_DUE_WEEKS } from "./departures.math";
import type { BalancesPageFilter, DepartureFilter, TicketsPageFilter } from "./departures.types";

/**
 * Where a departure row lives: organisation first (through the client), test deals out,
 * the shop narrowed when asked, live bookings only (shared rule: booking active and not LOST; the deal's is_active flag is
 * not required, so a lost quote on the same deal never hides a booking), and the travel-date window. Callers join
 * transaction and client_table.
 */
export function departureConds(f: DepartureFilter): SQL[] {
  return [
    ...bookingDealScopeConds({ orgId: f.orgId, branchId: f.branchId ?? undefined }),
    ...(f.fromYmd ? [gte(booking.travel_date, f.fromYmd)] : []),
    ...(f.toExclYmd ? [lt(booking.travel_date, f.toExclYmd)] : []),
    ...(f.bookingId ? [eq(booking.id, f.bookingId)] : []),
  ];
}

export function departureWhere(f: DepartureFilter): SQL {
  return and(...departureConds(f)) as SQL;
}

/** The client's full name as the page shows it: "first surname", trimmed. */
export function clientNameExpr(): SQL<string> {
  return sql<string>`btrim(concat_ws(' ', ${clientTable.firstName}, ${clientTable.surename}))`;
}

/**
 * Final-balance date: travel date minus the operator's balance-due weeks (14 when there is no operator link).
 * The same rule as math.finalBalanceDate; `departures.paging.integration.test.ts` keeps the two equal.
 */
export function finalBalanceDateExpr(): SQL<string> {
  return sql<string>`(${booking.travel_date} - (COALESCE(${org_tour_operator.balance_due_weeks}, ${sql.raw(String(DEFAULT_BALANCE_DUE_WEEKS))}) * 7))`;
}

/**
 * Balance due now, against London `todayYmd`: not ticked fully paid, not departed (travel date today or later) and
 * today on or after the final-balance date. The same rule as math.isBalanceDue plus the paid tick (toDepartureRow).
 */
export function dueNowExpr(todayYmd: string): SQL<boolean> {
  return sql<boolean>`(${bookingDepartureChecks.fullyPaid} IS NOT TRUE AND ${booking.travel_date} >= ${todayYmd}::date AND ${todayYmd}::date >= ${finalBalanceDateExpr()})`;
}

/** Case-insensitive "contains" over any of the fields (wildcards in the text are literal); no text = no condition. */
export function searchCond(q: string | null, fields: Array<SQL | AnyColumn>): SQL | undefined {
  const text = (q ?? "").trim();
  if (!text) return undefined;
  const pattern = `%${escapeLike(text)}%`;
  return or(...fields.map((f) => sql`${f} ILIKE ${pattern}`));
}

/** The Tickets list's conditions: the scope (upcoming), Show (completed tick), operator and search. */
export function ticketsConds(f: TicketsPageFilter): SQL[] {
  const conds = [...departureConds({ ...f, fromYmd: f.todayYmd, toExclYmd: null })];
  if (f.show === "todo") conds.push(sql`${bookingDepartureChecks.completed} IS NOT TRUE`);
  if (f.show === "done") conds.push(sql`${bookingDepartureChecks.completed} IS TRUE`);
  if (f.operator) conds.push(eq(tour_operator.name, f.operator));
  const search = searchCond(f.q, [booking.hays_ref, clientNameExpr(), destinationExpr(), tour_operator.name]);
  if (search) conds.push(search);
  return conds;
}

/** The Balances list's conditions: the scope (upcoming), Show (fully paid tick), supplier and search. */
export function balancesConds(f: BalancesPageFilter): SQL[] {
  const conds = [...departureConds({ ...f, fromYmd: f.todayYmd, toExclYmd: null })];
  if (f.show === "unpaid") conds.push(sql`${bookingDepartureChecks.fullyPaid} IS NOT TRUE`);
  if (f.show === "paid") conds.push(sql`${bookingDepartureChecks.fullyPaid} IS TRUE`);
  if (f.supplier) conds.push(eq(tour_operator.name, f.supplier));
  const search = searchCond(f.q, [booking.hays_ref, clientNameExpr(), destinationExpr(), tour_operator.name, booking.supplier_ref]);
  if (search) conds.push(search);
  return conds;
}

/** Travel date, then name, then booking id: the Tickets order (and the Balances order after due-now). */
export function travelThenNameOrder(): SQL[] {
  return [
    sql`${booking.travel_date} ASC`,
    sql`lower(${clientTable.firstName} || ' ' || ${clientTable.surename}) ASC`,
    sql`${booking.id} ASC`,
  ];
}

/** Primary accommodation's destination, the same path the pipeline uses for destination_name. */
export function destinationExpr(): SQL<string | null> {
  return sql<string | null>`(
    SELECT d.name FROM booking_accomodation ba
    JOIN accomodation_list_table al ON ba.accomodation_id = al.id
    JOIN resorts_table r ON al.resorts_id = r.id
    JOIN destination_table d ON r.destination_id = d.id
    WHERE ba.booking_id = ${booking.id}
    ORDER BY ba.is_primary DESC NULLS LAST, ba.id
    LIMIT 1
  )`;
}
