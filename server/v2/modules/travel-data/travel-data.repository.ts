import { and, asc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { db } from '../../config/database';
import {
  accomodation_list, accomodation_type, accommodation_board_basis, accommodation_room_type, airport, board_basis, booking,
  booking_accomodation, country, destination, destination_airport, enquiry_accomodation, enquiry_table, package_type, quote,
  quote_accomodation, resorts, room_type, transaction,
} from '@shared/schema';
import type { TravelAirportRef, TravelHotelFilter, TravelPlaceLevel, TravelTypeKind } from '@shared/travel-data/travel-data.contract';
import { escapeLike } from '../../utils/escape-like';
import type { ImportPlan, ImportRef, ExistingPlaces, ImportCommitResult } from './travel-import.types';

function contains(col: AnyPgColumn, text: string): SQL {
  return sql`${col} ILIKE ${`%${escapeLike(text)}%`}`;
}

/** A hotel with no star rating, no board type or no room type: the "missing details" rule used everywhere. */
function missingDetailsSql(): SQL {
  return sql`(${isNull(accomodation_list.star_rating)}
    OR NOT EXISTS (SELECT 1 FROM ${accommodation_board_basis} WHERE ${accommodation_board_basis.accommodation_id} = ${accomodation_list.id})
    OR NOT EXISTS (SELECT 1 FROM ${accommodation_room_type} WHERE ${accommodation_room_type.accommodation_id} = ${accomodation_list.id}))`;
}

async function groupedCount(rows: Promise<{ id: string | null; n: number }[]>): Promise<Map<string, number>> {
  return new Map((await rows).filter((r): r is { id: string; n: number } => r.id !== null).map((r) => [r.id, Number(r.n)]));
}

export interface HotelQuery {
  resortId?: string;
  countryId?: string;
  filter: TravelHotelFilter;
  /** Scope of the 'unused' filter: an agency id, or null/undefined for the whole platform. */
  orgId?: string | null;
  /** Hotels missing details first, then A to Z (the All hotels table). */
  missingFirst?: boolean;
  search?: string;
  page: number;
  pageSize: number;
}

export interface HotelDbRow {
  id: string;
  name: string;
  description: string | null;
  starRating: number | null;
  isActive: boolean;
  accommodationTypeId: string | null;
  accommodationTypeName: string | null;
  resortId: string | null;
  resortName: string | null;
  destinationId: string | null;
  destinationName: string | null;
  countryId: string | null;
  countryName: string | null;
}

export interface SearchDbRow {
  level: TravelPlaceLevel;
  id: string;
  name: string;
  isActive: boolean;
  countryId: string | null;
  countryName: string | null;
  destinationId: string | null;
  destinationName: string | null;
  resortId: string | null;
  resortName: string | null;
}

export const travelDataRepository = {
  // ── Overview ───────────────────────────────────────────────────────────────
  async countries() {
    return db.select().from(country).orderBy(sql`lower(${country.country_name})`);
  },

  /** Counts under each country, keyed by country id. */
  async rollups() {
    const [destinations, resortCounts, hotels, airports, missingHotels] = await Promise.all([
      groupedCount(db.select({ id: destination.country_id, n: sql<number>`count(*)::int` }).from(destination).groupBy(destination.country_id)),
      groupedCount(
        db.select({ id: destination.country_id, n: sql<number>`count(*)::int` })
          .from(resorts).innerJoin(destination, eq(resorts.destination_id, destination.id)).groupBy(destination.country_id),
      ),
      groupedCount(
        db.select({ id: destination.country_id, n: sql<number>`count(*)::int` })
          .from(accomodation_list)
          .innerJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
          .innerJoin(destination, eq(resorts.destination_id, destination.id))
          .groupBy(destination.country_id),
      ),
      groupedCount(db.select({ id: airport.country_id, n: sql<number>`count(*)::int` }).from(airport).groupBy(airport.country_id)),
      groupedCount(
        db.select({ id: destination.country_id, n: sql<number>`count(*)::int` })
          .from(accomodation_list)
          .innerJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
          .innerJoin(destination, eq(resorts.destination_id, destination.id))
          .where(missingDetailsSql())
          .groupBy(destination.country_id),
      ),
    ]);
    return { destinations, resorts: resortCounts, hotels, airports, missingHotels };
  },

  /** Hotels missing details under each resort, keyed by resort id. */
  async missingHotelCountsByResort(resortIds: string[]): Promise<Map<string, number>> {
    if (resortIds.length === 0) return new Map();
    return groupedCount(
      db.select({ id: accomodation_list.resorts_id, n: sql<number>`count(*)::int` })
        .from(accomodation_list)
        .where(and(inArray(accomodation_list.resorts_id, resortIds), missingDetailsSql()))
        .groupBy(accomodation_list.resorts_id),
    );
  },

  async totals() {
    const one = async (q: Promise<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);
    const n = sql<number>`count(*)::int`;
    const noBoardsSql = sql`NOT EXISTS (SELECT 1 FROM ${accommodation_board_basis} WHERE ${accommodation_board_basis.accommodation_id} = ${accomodation_list.id})`;
    const noRoomsSql = sql`NOT EXISTS (SELECT 1 FROM ${accommodation_room_type} WHERE ${accommodation_room_type.accommodation_id} = ${accomodation_list.id})`;
    const [countries, destinations, resortsTotal, hotels, withoutStars, withoutBoards, withoutRooms, hiddenCountries, hiddenDestinations, hiddenResorts, hiddenHotels, hiddenBoards, hiddenRooms, hiddenPackages, missingDetails] =
      await Promise.all([
        one(db.select({ n }).from(country)),
        one(db.select({ n }).from(destination)),
        one(db.select({ n }).from(resorts)),
        one(db.select({ n }).from(accomodation_list)),
        one(db.select({ n }).from(accomodation_list).where(isNull(accomodation_list.star_rating))),
        one(db.select({ n }).from(accomodation_list).where(sql`NOT EXISTS (SELECT 1 FROM ${accommodation_board_basis} WHERE ${accommodation_board_basis.accommodation_id} = ${accomodation_list.id})`)),
        one(db.select({ n }).from(accomodation_list).where(sql`NOT EXISTS (SELECT 1 FROM ${accommodation_room_type} WHERE ${accommodation_room_type.accommodation_id} = ${accomodation_list.id})`)),
        one(db.select({ n }).from(country).where(eq(country.is_active, false))),
        one(db.select({ n }).from(destination).where(eq(destination.is_active, false))),
        one(db.select({ n }).from(resorts).where(eq(resorts.is_active, false))),
        one(db.select({ n }).from(accomodation_list).where(eq(accomodation_list.is_active, false))),
        one(db.select({ n }).from(board_basis).where(eq(board_basis.is_active, false))),
        one(db.select({ n }).from(room_type).where(eq(room_type.is_active, false))),
        one(db.select({ n }).from(package_type).where(eq(package_type.is_active, false))),
        one(db.select({ n }).from(accomodation_list).where(sql`(${isNull(accomodation_list.star_rating)} OR ${noBoardsSql} OR ${noRoomsSql})`)),
      ]);
    return {
      countries,
      destinations,
      resorts: resortsTotal,
      hotels,
      hidden: hiddenCountries + hiddenDestinations + hiddenResorts + hiddenHotels + hiddenBoards + hiddenRooms + hiddenPackages,
      hotelsWithoutStars: withoutStars,
      hotelsWithoutBoards: withoutBoards,
      hotelsWithoutRooms: withoutRooms,
      hotelsMissingDetails: missingDetails,
      hiddenByLevel: { countries: hiddenCountries, destinations: hiddenDestinations, resorts: hiddenResorts, hotels: hiddenHotels },
    };
  },

  async typeCounts(): Promise<Record<TravelTypeKind, number>> {
    const n = sql<number>`count(*)::int`;
    const [boards] = await db.select({ n }).from(board_basis);
    const [rooms] = await db.select({ n }).from(room_type);
    const [packages] = await db.select({ n }).from(package_type);
    return { 'board-basis': Number(boards?.n ?? 0), 'room-types': Number(rooms?.n ?? 0), 'package-types': Number(packages?.n ?? 0) };
  },

  // ── Places ─────────────────────────────────────────────────────────────────
  async findCountry(id: string) {
    const [row] = await db.select().from(country).where(eq(country.id, id)).limit(1);
    return row ?? null;
  },

  async destinationsOfCountry(countryId: string) {
    return db.select().from(destination).where(eq(destination.country_id, countryId)).orderBy(sql`lower(${destination.name})`);
  },

  async resortsOfDestinations(destinationIds: string[]) {
    if (destinationIds.length === 0) return [];
    return db.select().from(resorts).where(inArray(resorts.destination_id, destinationIds)).orderBy(sql`lower(${resorts.name})`);
  },

  async hotelCountsByResort(resortIds: string[]): Promise<Map<string, number>> {
    if (resortIds.length === 0) return new Map();
    return groupedCount(
      db.select({ id: accomodation_list.resorts_id, n: sql<number>`count(*)::int` })
        .from(accomodation_list).where(inArray(accomodation_list.resorts_id, resortIds)).groupBy(accomodation_list.resorts_id),
    );
  },

  async airportsByDestination(destinationIds: string[]): Promise<Map<string, TravelAirportRef[]>> {
    const out = new Map<string, TravelAirportRef[]>();
    if (destinationIds.length === 0) return out;
    const rows = await db
      .select({ destinationId: destination_airport.destination_id, id: airport.id, code: airport.airport_code, name: airport.airport_name })
      .from(destination_airport)
      .innerJoin(airport, eq(destination_airport.airport_id, airport.id))
      .where(inArray(destination_airport.destination_id, destinationIds))
      .orderBy(asc(airport.airport_code));
    for (const r of rows) {
      const list = out.get(r.destinationId) ?? [];
      list.push({ id: r.id, code: r.code, name: r.name });
      out.set(r.destinationId, list);
    }
    return out;
  },

  // ── Hotels ─────────────────────────────────────────────────────────────────
  async hotels(q: HotelQuery): Promise<{ rows: HotelDbRow[]; total: number }> {
    const conditions: SQL[] = [];
    if (q.resortId) conditions.push(eq(accomodation_list.resorts_id, q.resortId));
    if (q.countryId) conditions.push(eq(destination.country_id, q.countryId));
    if (q.search) conditions.push(contains(accomodation_list.name, q.search));
    if (q.filter === 'hidden') conditions.push(eq(accomodation_list.is_active, false));
    if (q.filter === 'no_stars') conditions.push(isNull(accomodation_list.star_rating));
    const noBoards = sql`NOT EXISTS (SELECT 1 FROM ${accommodation_board_basis} WHERE ${accommodation_board_basis.accommodation_id} = ${accomodation_list.id})`;
    const noRooms = sql`NOT EXISTS (SELECT 1 FROM ${accommodation_room_type} WHERE ${accommodation_room_type.accommodation_id} = ${accomodation_list.id})`;
    if (q.filter === 'no_boards') conditions.push(noBoards);
    if (q.filter === 'no_rooms') conditions.push(noRooms);
    if (q.filter === 'missing') conditions.push(missingDetailsSql());
    if (q.filter === 'five') conditions.push(eq(accomodation_list.star_rating, 5));
    if (q.filter === 'unused') {
      const org = q.orgId ? sql` AND ${transaction.org_id} = ${q.orgId}` : sql``;
      conditions.push(sql`NOT EXISTS (
        SELECT 1 FROM ${quote_accomodation} JOIN ${quote} ON ${quote.id} = ${quote_accomodation.quote_id}
          JOIN ${transaction} ON ${transaction.id} = ${quote.transaction_id}
          WHERE ${quote_accomodation.accomodation_id} = ${accomodation_list.id}${org})`);
      conditions.push(sql`NOT EXISTS (
        SELECT 1 FROM ${booking_accomodation} JOIN ${booking} ON ${booking.id} = ${booking_accomodation.booking_id}
          JOIN ${transaction} ON ${transaction.id} = ${booking.transaction_id}
          WHERE ${booking_accomodation.accomodation_id} = ${accomodation_list.id}${org})`);
      conditions.push(sql`NOT EXISTS (
        SELECT 1 FROM ${enquiry_accomodation} JOIN ${enquiry_table} ON ${enquiry_table.id} = ${enquiry_accomodation.enquiry_id}
          JOIN ${transaction} ON ${transaction.id} = ${enquiry_table.transaction_id}
          WHERE ${enquiry_accomodation.accomodation_id} = ${accomodation_list.id}${org})`);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const base = () =>
      db
        .select({
          id: accomodation_list.id,
          name: accomodation_list.name,
          description: accomodation_list.description,
          starRating: accomodation_list.star_rating,
          isActive: accomodation_list.is_active,
          accommodationTypeId: accomodation_list.type_id,
          accommodationTypeName: accomodation_type.type,
          resortId: resorts.id,
          resortName: resorts.name,
          destinationId: destination.id,
          destinationName: destination.name,
          countryId: country.id,
          countryName: country.country_name,
        })
        .from(accomodation_list)
        .leftJoin(accomodation_type, eq(accomodation_list.type_id, accomodation_type.id))
        .leftJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
        .leftJoin(destination, eq(resorts.destination_id, destination.id))
        .leftJoin(country, eq(destination.country_id, country.id));

    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(accomodation_list)
      .leftJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
      .leftJoin(destination, eq(resorts.destination_id, destination.id))
      .where(where);
    const rows = await base()
      .where(where)
      .orderBy(...(q.missingFirst ? [sql`(CASE WHEN ${missingDetailsSql()} THEN 0 ELSE 1 END)`] : []), sql`lower(${accomodation_list.name})`, asc(accomodation_list.id))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    return { rows, total: Number(n) };
  },

  async hotelLinkIds(hotelIds: string[]): Promise<{ boards: Map<string, string[]>; rooms: Map<string, string[]> }> {
    const boards = new Map<string, string[]>();
    const rooms = new Map<string, string[]>();
    if (hotelIds.length === 0) return { boards, rooms };
    const [b, r] = await Promise.all([
      db.select().from(accommodation_board_basis).where(inArray(accommodation_board_basis.accommodation_id, hotelIds)),
      db.select().from(accommodation_room_type).where(inArray(accommodation_room_type.accommodation_id, hotelIds)),
    ]);
    for (const x of b) boards.set(x.accommodation_id, [...(boards.get(x.accommodation_id) ?? []), x.board_basis_id]);
    for (const x of r) rooms.set(x.accommodation_id, [...(rooms.get(x.accommodation_id) ?? []), x.room_type_id]);
    return { boards, rooms };
  },

  // ── Search ─────────────────────────────────────────────────────────────────
  async search(text: string, perLevel: number): Promise<SearchDbRow[]> {
    const [countries, destinations, resortRows, hotels] = await Promise.all([
      db.select({ id: country.id, name: country.country_name, isActive: country.is_active }).from(country)
        .where(contains(country.country_name, text)).orderBy(sql`lower(${country.country_name})`).limit(perLevel),
      db.select({ id: destination.id, name: destination.name, isActive: destination.is_active, countryId: country.id, countryName: country.country_name })
        .from(destination).leftJoin(country, eq(destination.country_id, country.id))
        .where(contains(destination.name, text)).orderBy(sql`lower(${destination.name})`).limit(perLevel),
      db.select({
        id: resorts.id, name: resorts.name, isActive: resorts.is_active,
        destinationId: destination.id, destinationName: destination.name, countryId: country.id, countryName: country.country_name,
      })
        .from(resorts).leftJoin(destination, eq(resorts.destination_id, destination.id)).leftJoin(country, eq(destination.country_id, country.id))
        .where(contains(resorts.name, text)).orderBy(sql`lower(${resorts.name})`).limit(perLevel),
      db.select({
        id: accomodation_list.id, name: accomodation_list.name, isActive: accomodation_list.is_active,
        resortId: resorts.id, resortName: resorts.name, destinationId: destination.id, destinationName: destination.name,
        countryId: country.id, countryName: country.country_name,
      })
        .from(accomodation_list).leftJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
        .leftJoin(destination, eq(resorts.destination_id, destination.id)).leftJoin(country, eq(destination.country_id, country.id))
        .where(contains(accomodation_list.name, text)).orderBy(sql`lower(${accomodation_list.name})`).limit(perLevel),
    ]);
    const blank = { countryId: null, countryName: null, destinationId: null, destinationName: null, resortId: null, resortName: null };
    return [
      ...countries.map((r): SearchDbRow => ({ ...blank, level: 'country', ...r })),
      ...destinations.map((r): SearchDbRow => ({ ...blank, level: 'destination', ...r })),
      ...resortRows.map((r): SearchDbRow => ({ ...blank, level: 'resort', ...r })),
      ...hotels.map((r): SearchDbRow => ({ ...blank, level: 'hotel', ...r })),
    ];
  },

  // ── Types ──────────────────────────────────────────────────────────────────
  async typeRows(kind: TravelTypeKind) {
    if (kind === 'board-basis') {
      const rows = await db.select().from(board_basis).orderBy(sql`lower(${board_basis.type})`);
      return rows.map((r) => ({ id: r.id, name: r.type, code: r.code, description: r.description, isActive: r.is_active }));
    }
    if (kind === 'room-types') {
      const rows = await db.select().from(room_type).orderBy(sql`lower(${room_type.name})`);
      return rows.map((r) => ({ id: r.id, name: r.name ?? '', code: r.code, description: r.description, isActive: r.is_active }));
    }
    const rows = await db.select().from(package_type).orderBy(sql`lower(${package_type.name})`);
    return rows.map((r) => ({ id: r.id, name: r.name, code: r.code, description: r.description, isActive: r.is_active }));
  },

  /** The display name of any place or type, or null when it does not exist. */
  async findName(level: TravelPlaceLevel | TravelTypeKind, id: string): Promise<string | null> {
    if (level === 'country') return (await db.select({ v: country.country_name }).from(country).where(eq(country.id, id)).limit(1))[0]?.v ?? null;
    if (level === 'destination') return (await db.select({ v: destination.name }).from(destination).where(eq(destination.id, id)).limit(1))[0]?.v ?? null;
    if (level === 'resort') return (await db.select({ v: resorts.name }).from(resorts).where(eq(resorts.id, id)).limit(1))[0]?.v ?? null;
    if (level === 'hotel') return (await db.select({ v: accomodation_list.name }).from(accomodation_list).where(eq(accomodation_list.id, id)).limit(1))[0]?.v ?? null;
    if (level === 'board-basis') return (await db.select({ v: board_basis.type }).from(board_basis).where(eq(board_basis.id, id)).limit(1))[0]?.v ?? null;
    if (level === 'room-types') return (await db.select({ v: room_type.name }).from(room_type).where(eq(room_type.id, id)).limit(1))[0]?.v ?? null;
    return (await db.select({ v: package_type.name }).from(package_type).where(eq(package_type.id, id)).limit(1))[0]?.v ?? null;
  },

  // ── Export / import ────────────────────────────────────────────────────────
  async exportRows() {
    return db
      .select({
        country: country.country_name,
        countryCode: country.country_code,
        currency: country.currency,
        destination: destination.name,
        destinationType: destination.type,
        resort: resorts.name,
        transferMinutes: resorts.transfer_minutes,
        hotel: accomodation_list.name,
        starRating: accomodation_list.star_rating,
      })
      .from(country)
      .leftJoin(destination, eq(destination.country_id, country.id))
      .leftJoin(resorts, eq(resorts.destination_id, destination.id))
      .leftJoin(accomodation_list, eq(accomodation_list.resorts_id, resorts.id))
      .orderBy(sql`lower(${country.country_name})`, sql`lower(${destination.name})`, sql`lower(${resorts.name})`, sql`lower(${accomodation_list.name})`);
  },

  /** Every existing place, for matching CSV rows by name. */
  async existingPlaces(): Promise<ExistingPlaces> {
    const [countries, destinations, resortRows, hotels] = await Promise.all([
      db.select({ id: country.id, name: country.country_name }).from(country),
      db.select({ id: destination.id, parentId: destination.country_id, name: destination.name }).from(destination),
      db.select({ id: resorts.id, parentId: resorts.destination_id, name: resorts.name }).from(resorts),
      db.select({ id: accomodation_list.id, parentId: accomodation_list.resorts_id, name: accomodation_list.name }).from(accomodation_list),
    ]);
    return { countries, destinations, resorts: resortRows, hotels };
  },

  /** Inserts the plan's new places and hotels, parents first, all or nothing. Returns the new ids per level. */
  async commitImport(plan: ImportPlan): Promise<ImportCommitResult> {
    return db.transaction(async (tx) => {
      const countryIds = new Map<string, string>();
      const destinationIds = new Map<string, string>();
      const resortIds = new Map<string, string>();
      const resolve = (ref: ImportRef | null, made: Map<string, string>): string | null =>
        ref === null ? null : 'id' in ref ? ref.id : (made.get(ref.key) ?? null);

      for (const c of plan.countries) {
        const [row] = await tx.insert(country).values({ country_name: c.name, country_code: c.code, currency: c.currency }).returning({ id: country.id });
        countryIds.set(c.key, row.id);
      }
      for (const d of plan.destinations) {
        const [row] = await tx.insert(destination).values({ name: d.name, type: d.type, country_id: resolve(d.parent, countryIds) }).returning({ id: destination.id });
        destinationIds.set(d.key, row.id);
      }
      for (const r of plan.resorts) {
        const [row] = await tx.insert(resorts).values({ name: r.name, transfer_minutes: r.transferMinutes, destination_id: resolve(r.parent, destinationIds) }).returning({ id: resorts.id });
        resortIds.set(r.key, row.id);
      }
      const hotelIds: string[] = [];
      for (const h of plan.hotels) {
        const [row] = await tx.insert(accomodation_list).values({ name: h.name, star_rating: h.starRating, resorts_id: resolve(h.parent, resortIds) }).returning({ id: accomodation_list.id });
        hotelIds.push(row.id);
      }
      return { countries: [...countryIds.values()], destinations: [...destinationIds.values()], resorts: [...resortIds.values()], hotels: hotelIds };
    });
  },
};
