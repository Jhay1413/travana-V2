import { sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import { db } from '../../config/database';
import {
  accomodation_list, accommodation_board_basis, accommodation_room_type, airport, booking, booking_accomodation,
  destination, enquiry_accomodation, enquiry_board_basis, enquiry_destination, enquiry_resorts, enquiry_table, quote,
  quote_accomodation, resorts, room_type, transaction,
} from '@shared/schema';
import type { TravelChildren, TravelTypeKind, TravelUsageCounts } from '@shared/travel-data/travel-data.contract';
import { EMPTY_USAGE, type UsageLevel } from './travel-data.types';

interface CountRow extends Record<string, unknown> {
  id: string;
  kind: string;
  n: number;
}

function idList(ids: string[]): SQL {
  return sql.join(ids.map((i) => sql`${i}`), sql`, `);
}

function toUsageMap(rows: CountRow[]): Map<string, TravelUsageCounts> {
  const out = new Map<string, TravelUsageCounts>();
  for (const r of rows) {
    const cur = out.get(r.id) ?? { ...EMPTY_USAGE };
    if (r.kind === 'quote') cur.quotes = Number(r.n);
    else if (r.kind === 'booking') cur.bookings = Number(r.n);
    else if (r.kind === 'enquiry') cur.enquiries = Number(r.n);
    out.set(r.id, cur);
  }
  return out;
}

const COLUMN_FOR_LEVEL: Record<UsageLevel, SQL> = {
  country: sql`refs.country_id`,
  destination: sql`refs.destination_id`,
  resort: sql`refs.resort_id`,
  hotel: sql`refs.hotel_id`,
};

// One row per (quote | booking | enquiry) that touches a place, with the place's whole chain, so any level can be
// counted from the same set. Quotes and bookings reach a place through their hotels; enquiries also name
// destinations and resorts directly.
function hotelChain(hotelFk: SQL): SQL {
  return sql`
    JOIN ${accomodation_list} ON ${accomodation_list.id} = ${hotelFk}
    LEFT JOIN ${resorts} ON ${resorts.id} = ${accomodation_list.resorts_id}
    LEFT JOIN ${destination} ON ${destination.id} = ${resorts.destination_id}`;
}

function placeRefs(): SQL {
  const select = (kind: string, ref: SQL, org: SQL) =>
    sql`SELECT ${kind}::text AS kind, ${ref} AS ref_id, ${org} AS org_id, ${accomodation_list.id} AS hotel_id, ${resorts.id} AS resort_id, ${destination.id} AS destination_id, ${destination.country_id} AS country_id`;
  return sql`
    ${select('quote', sql`${quote.id}`, sql`${transaction.org_id}`)}
      FROM ${quote_accomodation}
      JOIN ${quote} ON ${quote.id} = ${quote_accomodation.quote_id}
      JOIN ${transaction} ON ${transaction.id} = ${quote.transaction_id}
      ${hotelChain(sql`${quote_accomodation.accomodation_id}`)}
    UNION ALL
    ${select('booking', sql`${booking.id}`, sql`${transaction.org_id}`)}
      FROM ${booking_accomodation}
      JOIN ${booking} ON ${booking.id} = ${booking_accomodation.booking_id}
      JOIN ${transaction} ON ${transaction.id} = ${booking.transaction_id}
      ${hotelChain(sql`${booking_accomodation.accomodation_id}`)}
    UNION ALL
    ${select('enquiry', sql`${enquiry_table.id}`, sql`${transaction.org_id}`)}
      FROM ${enquiry_accomodation}
      JOIN ${enquiry_table} ON ${enquiry_table.id} = ${enquiry_accomodation.enquiry_id}
      JOIN ${transaction} ON ${transaction.id} = ${enquiry_table.transaction_id}
      ${hotelChain(sql`${enquiry_accomodation.accomodation_id}`)}
    UNION ALL
    SELECT 'enquiry'::text, ${enquiry_table.id}, ${transaction.org_id}, NULL::uuid, ${resorts.id}, ${destination.id}, ${destination.country_id}
      FROM ${enquiry_resorts}
      JOIN ${enquiry_table} ON ${enquiry_table.id} = ${enquiry_resorts.enquiry_id}
      JOIN ${transaction} ON ${transaction.id} = ${enquiry_table.transaction_id}
      JOIN ${resorts} ON ${resorts.id} = ${enquiry_resorts.resorts_id}
      LEFT JOIN ${destination} ON ${destination.id} = ${resorts.destination_id}
    UNION ALL
    SELECT 'enquiry'::text, ${enquiry_table.id}, ${transaction.org_id}, NULL::uuid, NULL::uuid, ${destination.id}, ${destination.country_id}
      FROM ${enquiry_destination}
      JOIN ${enquiry_table} ON ${enquiry_table.id} = ${enquiry_destination.enquiry_id}
      JOIN ${transaction} ON ${transaction.id} = ${enquiry_table.transaction_id}
      JOIN ${destination} ON ${destination.id} = ${enquiry_destination.destination_id}`;
}

// quote / booking room_type is mostly the room type's UUID (the pickers store the id) but older rows hold free text,
// so a room type matches by id text OR by case-insensitive name.
function roomMatch(roomText: SQL): SQL {
  return sql`(${room_type.id}::text = trim(${roomText}) OR lower(trim(${room_type.name})) = lower(trim(${roomText})))`;
}

// Types: board basis by id, package type by id, room type by case-insensitive NAME (free text on quotes / bookings).
function typeRefs(kind: TravelTypeKind): SQL {
  if (kind === 'board-basis') {
    return sql`
      SELECT 'quote'::text AS kind, ${quote.id} AS ref_id, ${transaction.org_id} AS org_id, ${quote_accomodation.board_basis_id} AS type_id
        FROM ${quote_accomodation}
        JOIN ${quote} ON ${quote.id} = ${quote_accomodation.quote_id}
        JOIN ${transaction} ON ${transaction.id} = ${quote.transaction_id}
      UNION ALL
      SELECT 'booking'::text, ${booking.id}, ${transaction.org_id}, ${booking_accomodation.board_basis_id}
        FROM ${booking_accomodation}
        JOIN ${booking} ON ${booking.id} = ${booking_accomodation.booking_id}
        JOIN ${transaction} ON ${transaction.id} = ${booking.transaction_id}
      UNION ALL
      SELECT 'enquiry'::text, ${enquiry_table.id}, ${transaction.org_id}, ${enquiry_board_basis.board_basis_id}
        FROM ${enquiry_board_basis}
        JOIN ${enquiry_table} ON ${enquiry_table.id} = ${enquiry_board_basis.enquiry_id}
        JOIN ${transaction} ON ${transaction.id} = ${enquiry_table.transaction_id}`;
  }
  if (kind === 'room-types') {
    return sql`
      SELECT 'quote'::text AS kind, ${quote.id} AS ref_id, ${transaction.org_id} AS org_id, ${room_type.id} AS type_id
        FROM ${quote_accomodation}
        JOIN ${quote} ON ${quote.id} = ${quote_accomodation.quote_id}
        JOIN ${transaction} ON ${transaction.id} = ${quote.transaction_id}
        JOIN ${room_type} ON ${roomMatch(sql`${quote_accomodation.room_type}`)}
      UNION ALL
      SELECT 'booking'::text, ${booking.id}, ${transaction.org_id}, ${room_type.id}
        FROM ${booking_accomodation}
        JOIN ${booking} ON ${booking.id} = ${booking_accomodation.booking_id}
        JOIN ${transaction} ON ${transaction.id} = ${booking.transaction_id}
        JOIN ${room_type} ON ${roomMatch(sql`${booking_accomodation.room_type}`)}`;
  }
  return sql`
    SELECT 'quote'::text AS kind, ${quote.id} AS ref_id, ${transaction.org_id} AS org_id, ${quote.holiday_type_id} AS type_id
      FROM ${quote} JOIN ${transaction} ON ${transaction.id} = ${quote.transaction_id}
    UNION ALL
    SELECT 'booking'::text, ${booking.id}, ${transaction.org_id}, ${booking.holiday_type_id}
      FROM ${booking} JOIN ${transaction} ON ${transaction.id} = ${booking.transaction_id}
    UNION ALL
    SELECT 'enquiry'::text, ${enquiry_table.id}, ${transaction.org_id}, ${enquiry_table.holiday_type_id}
      FROM ${enquiry_table} JOIN ${transaction} ON ${transaction.id} = ${enquiry_table.transaction_id}`;
}

async function countBy(refs: SQL, idColumn: SQL, ids: string[] | null, orgId: string | null): Promise<Map<string, TravelUsageCounts>> {
  if (ids && ids.length === 0) return new Map();
  const idFilter = ids ? sql`AND ${idColumn} IN (${idList(ids)})` : sql``;
  const orgFilter = orgId ? sql`AND refs.org_id = ${orgId}` : sql``;
  const result = await db.execute<CountRow>(sql`
    SELECT ${idColumn} AS id, refs.kind AS kind, count(DISTINCT refs.ref_id)::int AS n
    FROM (${refs}) refs
    WHERE ${idColumn} IS NOT NULL ${idFilter} ${orgFilter}
    GROUP BY 1, 2`);
  return toUsageMap(result.rows);
}

interface TickRow extends Record<string, unknown> {
  id: string;
  n: number;
}

export const travelUsageRepository = {
  /**
   * Distinct quotes / bookings / enquiries that touch each place (the place itself or anything under it).
   * `ids` null = every place of that level that has any. `orgId` null = platform totals.
   */
  async placeUsage(level: UsageLevel, ids: string[] | null, orgId: string | null): Promise<Map<string, TravelUsageCounts>> {
    return countBy(placeRefs(), COLUMN_FOR_LEVEL[level], ids, orgId);
  },

  /** Same for board bases, room types (matched by name, ignoring case) and package types. */
  async typeUsage(kind: TravelTypeKind, ids: string[] | null, orgId: string | null): Promise<Map<string, TravelUsageCounts>> {
    return countBy(typeRefs(kind), sql`refs.type_id`, ids, orgId);
  },

  /** How many hotels tick each board basis / room type. */
  async hotelTicks(kind: 'board-basis' | 'room-types', ids: string[] | null): Promise<Map<string, number>> {
    if (ids && ids.length === 0) return new Map();
    const [table, col] = kind === 'board-basis'
      ? [accommodation_board_basis, accommodation_board_basis.board_basis_id]
      : [accommodation_room_type, accommodation_room_type.room_type_id];
    const idFilter = ids ? sql`WHERE ${col} IN (${idList(ids)})` : sql``;
    const result = await db.execute<TickRow>(sql`SELECT ${col} AS id, count(*)::int AS n FROM ${table} ${idFilter} GROUP BY 1`);
    return new Map(result.rows.map((r) => [r.id, Number(r.n)]));
  },

  /**
   * Platform-wide count of the rows that reference an item, read straight from the referencing tables (no join through
   * quote / booking / enquiry / transaction), so a link row whose parent id is NULL still counts. Used by the delete
   * guard; the joined `placeUsage` / `typeUsage` stay for the per-agency display counts.
   */
  async directReferences(kind: UsageLevel | TravelTypeKind, id: string): Promise<number> {
    let query: SQL;
    if (kind === 'board-basis') {
      query = sql`SELECT (
        (SELECT count(*) FROM ${quote_accomodation} WHERE ${quote_accomodation.board_basis_id} = ${id})
        + (SELECT count(*) FROM ${booking_accomodation} WHERE ${booking_accomodation.board_basis_id} = ${id})
        + (SELECT count(*) FROM ${enquiry_board_basis} WHERE ${enquiry_board_basis.board_basis_id} = ${id})
      )::int AS n`;
    } else if (kind === 'room-types') {
      query = sql`SELECT (
        (SELECT count(*) FROM ${quote_accomodation} JOIN ${room_type} ON ${roomMatch(sql`${quote_accomodation.room_type}`)} WHERE ${room_type.id} = ${id})
        + (SELECT count(*) FROM ${booking_accomodation} JOIN ${room_type} ON ${roomMatch(sql`${booking_accomodation.room_type}`)} WHERE ${room_type.id} = ${id})
      )::int AS n`;
    } else if (kind === 'package-types') {
      query = sql`SELECT (
        (SELECT count(*) FROM ${quote} WHERE ${quote.holiday_type_id} = ${id})
        + (SELECT count(*) FROM ${booking} WHERE ${booking.holiday_type_id} = ${id})
        + (SELECT count(*) FROM ${enquiry_table} WHERE ${enquiry_table.holiday_type_id} = ${id})
      )::int AS n`;
    } else {
      const col = COLUMN_FOR_LEVEL[kind];
      // The same place chain as placeUsage, minus quote / booking / enquiry / transaction.
      const chain = (from: SQL, hotelFk: SQL) => sql`SELECT ${accomodation_list.id} AS hotel_id, ${resorts.id} AS resort_id, ${destination.id} AS destination_id, ${destination.country_id} AS country_id FROM ${from} ${hotelChain(hotelFk)}`;
      query = sql`SELECT count(*)::int AS n FROM (
        ${chain(sql`${quote_accomodation}`, sql`${quote_accomodation.accomodation_id}`)}
        UNION ALL ${chain(sql`${booking_accomodation}`, sql`${booking_accomodation.accomodation_id}`)}
        UNION ALL ${chain(sql`${enquiry_accomodation}`, sql`${enquiry_accomodation.accomodation_id}`)}
        UNION ALL SELECT NULL::uuid, ${resorts.id}, ${destination.id}, ${destination.country_id}
          FROM ${enquiry_resorts} JOIN ${resorts} ON ${resorts.id} = ${enquiry_resorts.resorts_id}
          LEFT JOIN ${destination} ON ${destination.id} = ${resorts.destination_id}
        UNION ALL SELECT NULL::uuid, NULL::uuid, ${destination.id}, ${destination.country_id}
          FROM ${enquiry_destination} JOIN ${destination} ON ${destination.id} = ${enquiry_destination.destination_id}
      ) refs WHERE ${col} = ${id}`;
    }
    const result = await db.execute<{ n: number } & Record<string, unknown>>(query);
    return Number(result.rows[0]?.n ?? 0);
  },

  /** What sits directly under a place: the rows that must be removed or moved before it can be deleted. */
  async children(level: UsageLevel, id: string): Promise<TravelChildren> {
    const count = async (table: PgTable, col: AnyPgColumn): Promise<number> => {
      const result = await db.execute<{ n: number } & Record<string, unknown>>(sql`SELECT count(*)::int AS n FROM ${table} WHERE ${col} = ${id}`);
      return Number(result.rows[0]?.n ?? 0);
    };
    if (level === 'country') {
      const [destinations, airports] = await Promise.all([count(destination, destination.country_id), count(airport, airport.country_id)]);
      return { destinations, airports };
    }
    if (level === 'destination') return { resorts: await count(resorts, resorts.destination_id) };
    if (level === 'resort') return { hotels: await count(accomodation_list, accomodation_list.resorts_id) };
    return {};
  },
};
