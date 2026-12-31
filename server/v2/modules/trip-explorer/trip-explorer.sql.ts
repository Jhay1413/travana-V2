import { sql, type SQL } from "drizzle-orm";
import { booking, clientTable, enquiry_table, quote, transaction, user } from "@shared/schema";
import {
  TRIP_KINDS,
  TRIP_STATUSES,
  type TripGroupKey,
  type TripSortKey,
} from "@shared/trip-explorer/trip-explorer.contract";
import type { Scope } from "../../utils/scope";
import { buildTransactionScopeConds } from "../../utils/scope-conditions";
import { bookingActiveCond, notTestDealCond } from "../../utils/live-booking";
import {
  bookingExtrasTotalExpr,
  quoteExtrasTotalExpr,
  totalBookingCommissionExpr,
  totalQuoteCommissionExpr,
} from "../../utils/commission-sql";
import { escapeLike, primaryQuoteConds } from "../transaction/transaction-pipeline.sql";
import type { SortDir, TripQuery } from "./trip-explorer.types";

/**
 * The ONE source every Trip Explorer read goes through: one row per deal at its CURRENT stage, as the Pipeline has it.
 *   on_enquiry -> its enquiry (Converted and deleted ones are out)
 *   on_quote   -> each primary quote (not a copy, not free, not deleted; LOST ones are included)
 *   on_booking -> its booking (not soft-deleted; LOST ones are included)
 * Test deals are out, and the caller's scope (buildTransactionScopeConds, the old Opportunities rule) is applied inside
 * each branch, so no filter can ever widen what a user sees. Filters live in `filterConds`, applied on the outside.
 *
 * The scope, formulas and filters are each defined exactly once in this file; the repository only composes them.
 * Every value that came from a request is a bound parameter.
 */

export type SrcColumn =
  | "id" | "kind" | "entity_id" | "transaction_id" | "client_id" | "client_name" | "title" | "reference"
  | "destination" | "status" | "travel_date" | "nights" | "adults" | "children" | "infants" | "guests"
  | "price" | "profit" | "created_at" | "agent_id" | "agent_name" | "source" | "title_set";

/** A column of the derived table `src`. Names come from the union above, never from a request. */
export const src = (c: SrcColumn): SQL => sql.raw(`src.${c}`);

const num = (col: unknown): SQL => sql`COALESCE(CAST(${col} AS NUMERIC), 0)`;
const list = (values: readonly string[]): SQL => sql.join(values.map((v) => sql`${v}`), sql`, `);
const textArray = (values: readonly string[]): SQL => sql`ARRAY[${list(values)}]::text[]`;

const clientNameExpr = sql`COALESCE(NULLIF(BTRIM(concat_ws(' ', NULLIF(NULLIF(${clientTable.title}, 'NULL'), ''), ${clientTable.firstName}, ${clientTable.surename})), ''), 'Unknown')`;
const agentNameExpr = sql`COALESCE(NULLIF(BTRIM(${user.name}), ''), NULLIF(BTRIM(${user.firstName}), ''), 'Unknown')`;
const titleOf = (col: unknown): SQL => sql`COALESCE(NULLIF(BTRIM(${col}), ''), 'Untitled')`;
/** True when a title is really stored (the search must not match the 'Untitled' placeholder). */
const titleSetOf = (col: unknown): SQL => sql`(NULLIF(BTRIM(${col}), '') IS NOT NULL)`;
const guestsOf = (a: unknown, c: unknown, i: unknown): SQL => sql`(COALESCE(${a}, 0) + COALESCE(${c}, 0) + COALESCE(${i}, 0))`;

const enquiryDestination = sql`(
  SELECT d.name FROM enquiry_destination ed
  JOIN destination_table d ON ed.destination_id = d.id
  WHERE ed.enquiry_id = ${enquiry_table.id}
  ORDER BY d.name
  LIMIT 1
)`;
const quoteDestination = sql`(
  SELECT d.name FROM quote_accomodation qa
  JOIN accomodation_list_table al ON qa.accomodation_id = al.id
  JOIN resorts_table r ON al.resorts_id = r.id
  JOIN destination_table d ON r.destination_id = d.id
  WHERE qa.quote_id = ${quote.id}
  ORDER BY qa.is_primary DESC NULLS LAST, qa.id
  LIMIT 1
)`;
const bookingDestination = sql`(
  SELECT d.name FROM booking_accomodation ba
  JOIN accomodation_list_table al ON ba.accomodation_id = al.id
  JOIN resorts_table r ON al.resorts_id = r.id
  JOIN destination_table d ON r.destination_id = d.id
  WHERE ba.booking_id = ${booking.id}
  ORDER BY ba.is_primary DESC NULLS LAST, ba.id
  LIMIT 1
)`;

const createdAtOf = (col: unknown): SQL => sql`COALESCE(${col}, ${transaction.created_at} AT TIME ZONE 'UTC')`;

/** Price: the Pipeline value formula (sales - discounts + service charge + extras not in the package). */
const quotePrice = sql`(${num(quote.sales_price)} - ${num(quote.discounts)} + ${num(quote.service_charge)} + ${quoteExtrasTotalExpr()})`;
const bookingPrice = sql`(${num(booking.sales_price)} - ${num(booking.discounts)} + ${num(booking.service_charge)} + ${bookingExtrasTotalExpr()})`;

const sharedJoins = sql`
  LEFT JOIN ${clientTable} ON ${clientTable.id} = ${transaction.client_id}
  LEFT JOIN ${user} ON ${user.id} = ${transaction.user_id}`;

function scopeWhere(scope: Scope): SQL {
  return sql.join([notTestDealCond(), ...buildTransactionScopeConds(scope)], sql` AND `);
}

function enquiryBranch(scope: Scope): SQL {
  return sql`
    SELECT
      'enquiry:' || ${enquiry_table.id}::text AS id,
      'enquiry'::text AS kind,
      ${enquiry_table.id} AS entity_id,
      ${transaction.id} AS transaction_id,
      ${transaction.client_id} AS client_id,
      ${clientNameExpr} AS client_name,
      ${titleOf(enquiry_table.title)} AS title,
      ${titleSetOf(enquiry_table.title)} AS title_set,
      NULL::text AS reference,
      ${enquiryDestination} AS destination,
      'enquiry:' || COALESCE(${enquiry_table.status}::text, 'NEW_LEAD') AS status,
      ${enquiry_table.travel_date}::date AS travel_date,
      ${enquiry_table.no_of_nights}::int AS nights,
      COALESCE(${enquiry_table.adults}, 0)::int AS adults,
      COALESCE(${enquiry_table.children}, 0)::int AS children,
      COALESCE(${enquiry_table.infants}, 0)::int AS infants,
      ${guestsOf(enquiry_table.adults, enquiry_table.children, enquiry_table.infants)}::int AS guests,
      NULLIF(CAST(${enquiry_table.budget} AS NUMERIC), 0) AS price,
      NULL::numeric AS profit,
      ${createdAtOf(enquiry_table.date_created)} AS created_at,
      ${transaction.user_id} AS agent_id,
      ${agentNameExpr} AS agent_name,
      ${transaction.lead_source}::text AS source
    FROM ${enquiry_table}
    JOIN ${transaction} ON ${enquiry_table.transaction_id} = ${transaction.id}
    ${sharedJoins}
    WHERE ${transaction.status} = 'on_enquiry'
      AND ${enquiry_table.deleted_at} IS NULL
      AND ${enquiry_table.is_active} IS NOT FALSE
      AND ${enquiry_table.status}::text IS DISTINCT FROM 'Converted'
      AND ${scopeWhere(scope)}`;
}

function quoteBranch(scope: Scope): SQL {
  return sql`
    SELECT
      'quote:' || ${quote.id}::text AS id,
      'quote'::text AS kind,
      ${quote.id} AS entity_id,
      ${transaction.id} AS transaction_id,
      ${transaction.client_id} AS client_id,
      ${clientNameExpr} AS client_name,
      ${titleOf(quote.title)} AS title,
      ${titleSetOf(quote.title)} AS title_set,
      NULL::text AS reference,
      ${quoteDestination} AS destination,
      'quote:' || COALESCE(${quote.quote_status}::text, 'quoted') AS status,
      ${quote.travel_date}::date AS travel_date,
      ${quote.num_of_nights}::int AS nights,
      COALESCE(${quote.adult}, 0)::int AS adults,
      COALESCE(${quote.child}, 0)::int AS children,
      COALESCE(${quote.infant}, 0)::int AS infants,
      ${guestsOf(quote.adult, quote.child, quote.infant)}::int AS guests,
      ${quotePrice}::numeric AS price,
      CAST(${totalQuoteCommissionExpr()} AS NUMERIC) AS profit,
      ${createdAtOf(quote.date_created)} AS created_at,
      ${transaction.user_id} AS agent_id,
      ${agentNameExpr} AS agent_name,
      ${transaction.lead_source}::text AS source
    FROM ${quote}
    JOIN ${transaction} ON ${primaryQuoteConds(true)}
    ${sharedJoins}
    WHERE ${transaction.status} = 'on_quote'
      AND ${scopeWhere(scope)}`;
}

function bookingBranch(scope: Scope): SQL {
  return sql`
    SELECT
      'booking:' || ${booking.id}::text AS id,
      'booking'::text AS kind,
      ${booking.id} AS entity_id,
      ${transaction.id} AS transaction_id,
      ${transaction.client_id} AS client_id,
      ${clientNameExpr} AS client_name,
      ${titleOf(booking.title)} AS title,
      ${titleSetOf(booking.title)} AS title_set,
      NULLIF(BTRIM(${booking.hays_ref}), '') AS reference,
      ${bookingDestination} AS destination,
      'booking:' || COALESCE(${booking.booking_status}::text, 'BOOKED') AS status,
      ${booking.travel_date}::date AS travel_date,
      ${booking.num_of_nights}::int AS nights,
      COALESCE(${booking.adult}, 0)::int AS adults,
      COALESCE(${booking.child}, 0)::int AS children,
      COALESCE(${booking.infant}, 0)::int AS infants,
      ${guestsOf(booking.adult, booking.child, booking.infant)}::int AS guests,
      ${bookingPrice}::numeric AS price,
      CAST(${totalBookingCommissionExpr()} AS NUMERIC) AS profit,
      ${createdAtOf(booking.date_created)} AS created_at,
      ${transaction.user_id} AS agent_id,
      ${agentNameExpr} AS agent_name,
      ${transaction.lead_source}::text AS source
    FROM ${booking}
    JOIN ${transaction} ON ${booking.transaction_id} = ${transaction.id}
    ${sharedJoins}
    WHERE ${transaction.status} = 'on_booking'
      AND ${bookingActiveCond}
      AND ${scopeWhere(scope)}`;
}

/**
 * `(... UNION ALL ...) AS src`, for the FROM clause. The OFFSET 0 stops Postgres flattening it: flattened, a column a
 * query names several times (destination, price) is run and JIT compiled once per mention, which takes many seconds.
 */
export function sourceFrom(scope: Scope): SQL {
  return sql`(SELECT * FROM (${enquiryBranch(scope)} UNION ALL ${quoteBranch(scope)} UNION ALL ${bookingBranch(scope)}) AS stages OFFSET 0) AS src`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------------------------------------------------

export interface FilterOptions {
  /** Section tiles: every filter except kind and statuses. */
  ignoreKindAndStatuses?: boolean;
  /** Limit to these TripRow.ids (an export of a selection). They are still inside the caller's scope. */
  ids?: readonly string[];
}

export function filterConds({ filters: f, bounds: b }: TripQuery, opts: FilterOptions = {}): SQL[] {
  const conds: SQL[] = [];
  if (!opts.ignoreKindAndStatuses) {
    if (f.kind !== "all") conds.push(sql`${src("kind")} = ${f.kind}`);
    if (f.statuses.length) conds.push(sql`${src("status")} IN (${list(f.statuses)})`);
  }
  if (f.agentIds.length) conds.push(sql`${src("agent_id")} IN (${list(f.agentIds)})`);
  if (b.travelFrom) conds.push(sql`${src("travel_date")} >= ${b.travelFrom}::date`);
  if (b.travelTo) conds.push(sql`${src("travel_date")} <= ${b.travelTo}::date`);
  if (b.createdFrom) conds.push(sql`(${src("created_at")} AT TIME ZONE 'Europe/London')::date >= ${b.createdFrom}::date`);
  if (b.createdTo) conds.push(sql`(${src("created_at")} AT TIME ZONE 'Europe/London')::date <= ${b.createdTo}::date`);
  switch (f.guests) {
    case "1-2": conds.push(sql`${src("guests")} BETWEEN 1 AND 2`); break;
    case "3-4": conds.push(sql`${src("guests")} BETWEEN 3 AND 4`); break;
    case "5+": conds.push(sql`${src("guests")} >= 5`); break;
    case "any": break;
  }
  if (f.destinations.length) conds.push(sql`${src("destination")} IN (${list(f.destinations)})`);
  if (f.sources.length) conds.push(sql`${src("source")} IN (${list(f.sources)})`);
  if (f.priceMin !== null) conds.push(sql`${src("price")} >= ${f.priceMin}`);
  if (f.priceMax !== null) conds.push(sql`${src("price")} <= ${f.priceMax}`);
  if (f.q) {
    const pattern = escapeLike(f.q);
    conds.push(sql`(
      ${src("client_name")} ILIKE ${pattern}
      OR (${src("title_set")} AND ${src("title")} ILIKE ${pattern})
      OR ${src("reference")} ILIKE ${pattern}
      OR ${src("destination")} ILIKE ${pattern}
    )`);
  }
  if (opts.ids) conds.push(opts.ids.length ? sql`${src("id")} IN (${list(opts.ids)})` : sql`FALSE`);
  return conds;
}

export function whereOf(conds: readonly SQL[]): SQL {
  return conds.length ? sql.join([...conds], sql` AND `) : sql`TRUE`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ordering and grouping
// ---------------------------------------------------------------------------------------------------------------------

export const KIND_ORDER: readonly string[] = TRIP_KINDS;
/** Every stored status key in display order (enquiry, then quote, then booking). */
export const STATUS_ORDER: readonly string[] = TRIP_KINDS.flatMap((k) => TRIP_STATUSES[k].map((s) => `${k}:${s}`));

const statusRank = sql`array_position(${textArray(STATUS_ORDER)}, ${src("status")})`;
const kindRank = sql`array_position(${textArray(KIND_ORDER)}, ${src("kind")})`;
const marginExpr = sql`(CASE WHEN ${src("price")} > 0 AND ${src("profit")} IS NOT NULL THEN ${src("profit")} / ${src("price")} END)`;

function sortExpr(sort: TripSortKey): SQL {
  switch (sort) {
    case "client": return sql`LOWER(${src("client_name")})`;
    case "title": return sql`LOWER(${src("title")})`;
    case "status": return statusRank;
    case "travel": return src("travel_date");
    case "guests": return src("guests");
    case "price": return src("price");
    case "profit": return src("profit");
    case "created": return src("created_at");
    case "kind": return kindRank;
    case "agent": return sql`LOWER(${src("agent_name")})`;
    case "source": return src("source");
    case "margin": return marginExpr;
  }
}

/** The requested sort (nulls always last), then newest first, then id: the same page every time. */
export function sortBy(sort: TripSortKey, dir: SortDir): SQL {
  const direction = dir === "asc" ? sql`ASC` : sql`DESC`;
  return sql`${sortExpr(sort)} ${direction} NULLS LAST, ${src("created_at")} DESC, ${src("id")} ASC`;
}

export interface GroupSpec {
  /** Stable group key (the contract's TripGroup.key). */
  key: SQL;
  /** Display label source: the key itself for status/kind/month/destination, the agent's name for agent. */
  label: SQL;
  /** Ascending order of the groups; the last entry is the key. Used by BOTH the items and the summary queries. */
  order: SQL[];
  /** The raw columns a summary GROUP BY needs, so key, label and order are all valid in an aggregate query. */
  groupBy: SQL[];
}

const monthExpr = sql`to_char(${src("travel_date")}, 'YYYY-MM')`;

export function groupSpec(group: Exclude<TripGroupKey, "none">): GroupSpec {
  switch (group) {
    case "status": {
      const key = src("status");
      return { key, label: key, order: [sql`COALESCE(${statusRank}, 999)`, key], groupBy: [key] };
    }
    case "kind": {
      const key = src("kind");
      return { key, label: key, order: [sql`COALESCE(${kindRank}, 999)`, key], groupBy: [key] };
    }
    case "agent": {
      const key = sql`COALESCE(${src("agent_id")}, '')`;
      return {
        key,
        label: sql`COALESCE(${src("agent_name")}, '')`,
        order: [sql`(${src("agent_id")} IS NULL)`, sql`LOWER(COALESCE(${src("agent_name")}, ''))`, key],
        groupBy: [src("agent_id"), src("agent_name")],
      };
    }
    case "month": {
      const key = sql`COALESCE(${monthExpr}, '')`;
      return { key, label: key, order: [sql`(${monthExpr} IS NULL)`, key], groupBy: [monthExpr] };
    }
    case "destination": {
      const key = sql`COALESCE(${src("destination")}, '')`;
      return {
        key,
        label: key,
        order: [sql`(${src("destination")} IS NULL)`, sql`LOWER(COALESCE(${src("destination")}, ''))`, key],
        groupBy: [src("destination")],
      };
    }
  }
}

/** The month a row belongs to for the calendar and the month chart (yyyy-mm of its travel date). */
export const MONTH_OF_TRAVEL: SQL = monthExpr;

export function groupOrderBy(spec: GroupSpec): SQL {
  return sql.join(spec.order.map((o) => sql`${o} ASC`), sql`, `);
}

/** Everything a TripRow needs, in the shape mapRow reads. Dates and numerics are text so the driver cannot reinterpret them. */
export const ROW_COLUMNS: SQL = sql`
  ${src("id")} AS id, ${src("kind")} AS kind, ${src("entity_id")}::text AS entity_id, ${src("transaction_id")}::text AS transaction_id,
  ${src("client_id")}::text AS client_id, ${src("client_name")} AS client_name, ${src("title")} AS title, ${src("reference")} AS reference,
  ${src("destination")} AS destination, ${src("status")} AS status, to_char(${src("travel_date")}, 'YYYY-MM-DD') AS travel_date,
  ${src("nights")} AS nights, ${src("adults")} AS adults, ${src("children")} AS children, ${src("infants")} AS infants,
  ${src("guests")} AS guests, ${src("price")}::text AS price, ${src("profit")}::text AS profit, ${src("created_at")} AS created_at,
  ${src("agent_id")} AS agent_id, ${src("agent_name")} AS agent_name, ${src("source")} AS source`;

/** count, price, profit, guests and priced-row count totals of the rows of a group. */
export const TOTALS_COLUMNS: SQL = sql`
  COUNT(*)::int AS count,
  COALESCE(SUM(${src("price")}), 0)::text AS price,
  COALESCE(SUM(${src("profit")}), 0)::text AS profit,
  COALESCE(SUM(${src("guests")}), 0)::int AS guests,
  COUNT(${src("price")})::int AS priced_count`;
