import { sql, type SQL } from "drizzle-orm";
import { booking, booking_upsell } from "@shared/schema";
import { totalBookingCommissionExpr } from "./commission-sql";

/*
 * Money subqueries computed ONCE per booking row. A money expression written out in several select columns or
 * filters is run (and JIT compiled) once per copy, which takes Postgres many seconds on a real agency. These put
 * it in a LATERAL subquery that is joined once; the query then reads the columns. The figures are unchanged.
 * Join with `.leftJoin(x.join, sql`true`)`, after `booking` is in the FROM.
 */

/** Never cuts a row off. Postgres cannot flatten a subquery that has a LIMIT, so its columns are computed once. */
export const NO_FLATTEN_LIMIT = 2_147_483_647;

/** Booking commission (package + line items), see totalBookingCommissionExpr. */
export function commissionOnce(): { join: SQL; commission: SQL<number> } {
  return {
    // OFFSET 0 keeps Postgres from flattening the subquery back into every place that reads it.
    join: sql`LATERAL (SELECT ${totalBookingCommissionExpr(booking.id)} AS commission OFFSET 0) AS booking_money`,
    commission: sql<number>`booking_money.commission`,
  };
}

/** Half-open [start, end) on booking_upsell.added_at; either bound may be left out. */
export interface UpsellRange {
  start?: Date;
  end?: Date;
}

/**
 * The booking's ACTIVE upsell commission and sales in each named window, from one pass over its upsells. Same rows
 * as totalUpsellCommissionExpr / totalUpsellSalesExpr; a column is NULL (not 0) when there are none, so SUM it.
 */
export function upsellsOnce<K extends string>(
  ranges: Record<K, UpsellRange>,
): { join: SQL; commission: (key: K) => SQL<number>; sales: (key: K) => SQL<number> } {
  const keys = Object.keys(ranges) as K[];
  const columns = keys.map((key, i) => {
    const { start, end } = ranges[key];
    const bounds: SQL[] = [];
    if (start) bounds.push(sql`${booking_upsell.added_at} >= ${start.toISOString()}`);
    if (end) bounds.push(sql`${booking_upsell.added_at} < ${end.toISOString()}`);
    const filter = bounds.length ? sql` FILTER (WHERE ${sql.join(bounds, sql` AND `)})` : sql``;
    return sql`SUM(CAST(${booking_upsell.commission} AS DECIMAL))${filter} AS ${sql.raw(`commission_${i}`)}, SUM(CAST(${booking_upsell.sales_price} AS DECIMAL))${filter} AS ${sql.raw(`sales_${i}`)}`;
  });
  const column = (prefix: string, key: K) => sql<number>`${sql.raw(`upsell_money.${prefix}_${keys.indexOf(key)}`)}`;
  return {
    join: sql`LATERAL (SELECT ${sql.join(columns, sql`, `)} FROM ${booking_upsell} WHERE ${booking_upsell.booking_id} = ${booking.id} AND ${booking_upsell.is_active} = true) AS upsell_money`,
    commission: (key) => column("commission", key),
    sales: (key) => column("sales", key),
  };
}
