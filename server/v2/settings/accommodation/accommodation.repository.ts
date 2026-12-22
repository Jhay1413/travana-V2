import { db } from '../../config/database';
import {
  accomodation_list, accomodation_type, accommodation_board_basis, accommodation_room_type, board_basis, country,
  destination, resorts, room_type, type InsertAccomodationList,
} from '@shared/schema';
import { sql, ilike, or, eq, asc, inArray } from 'drizzle-orm';

function parsePagination(query: Record<string, unknown>) {
  const page = Math.max(1, parseInt(query.page as string) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit as string) || 25));
  const search = ((query.search as string) || '').trim();
  const offset = (page - 1) * limit;
  return { page, limit, search, offset };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface AccommodationLinkIds {
  boardBasisIds?: string[];
  roomTypeIds?: string[];
}

async function replaceLinks(tx: Tx, accommodationId: string, links: AccommodationLinkIds): Promise<void> {
  if (links.boardBasisIds) {
    await tx.delete(accommodation_board_basis).where(eq(accommodation_board_basis.accommodation_id, accommodationId));
    const unique = [...new Set(links.boardBasisIds)];
    if (unique.length > 0) {
      await tx.insert(accommodation_board_basis).values(unique.map((board_basis_id) => ({ accommodation_id: accommodationId, board_basis_id })));
    }
  }
  if (links.roomTypeIds) {
    await tx.delete(accommodation_room_type).where(eq(accommodation_room_type.accommodation_id, accommodationId));
    const unique = [...new Set(links.roomTypeIds)];
    if (unique.length > 0) {
      await tx.insert(accommodation_room_type).values(unique.map((room_type_id) => ({ accommodation_id: accommodationId, room_type_id })));
    }
  }
}

export const accommodationSettingsRepository = {
  async findAll(query: Record<string, unknown>) {
    const { page, limit, search, offset } = parsePagination(query);
    const where = search
      ? or(ilike(accomodation_list.name, `%${search}%`), ilike(accomodation_list.description, `%${search}%`))
      : undefined;
    const [{ count }] = await db.select({ count: sql<number>`count(*)` }).from(accomodation_list).where(where);
    const rows = await db
      .select({
        id: accomodation_list.id,
        name: accomodation_list.name,
        description: accomodation_list.description,
        resorts_id: accomodation_list.resorts_id,
        type_id: accomodation_list.type_id,
        star_rating: accomodation_list.star_rating,
        is_active: accomodation_list.is_active,
        resort_name: resorts.name,
        accommodation_type_name: accomodation_type.type,
        destination_name: destination.name,
        country_name: country.country_name,
      })
      .from(accomodation_list)
      .leftJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
      .leftJoin(destination, eq(resorts.destination_id, destination.id))
      .leftJoin(country, eq(destination.country_id, country.id))
      .leftJoin(accomodation_type, eq(accomodation_list.type_id, accomodation_type.id))
      .where(where)
      .orderBy(asc(accomodation_list.name))
      .limit(limit)
      .offset(offset);
    return { rows, total: Number(count), page, limit, totalPages: Math.ceil(Number(count) / limit) };
  },

  async findById(id: string) {
    const [row] = await db.select().from(accomodation_list).where(eq(accomodation_list.id, id));
    return row || null;
  },

  async boardBasisIds(accommodationId: string): Promise<string[]> {
    const rows = await db.select({ id: accommodation_board_basis.board_basis_id }).from(accommodation_board_basis).where(eq(accommodation_board_basis.accommodation_id, accommodationId));
    return rows.map((r) => r.id).sort();
  },

  async roomTypeIds(accommodationId: string): Promise<string[]> {
    const rows = await db.select({ id: accommodation_room_type.room_type_id }).from(accommodation_room_type).where(eq(accommodation_room_type.accommodation_id, accommodationId));
    return rows.map((r) => r.id).sort();
  },

  async countBoardBasis(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(board_basis).where(inArray(board_basis.id, ids));
    return Number(n);
  },

  async countRoomTypes(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(room_type).where(inArray(room_type.id, ids));
    return Number(n);
  },

  async create(data: InsertAccomodationList, links: AccommodationLinkIds = {}) {
    return db.transaction(async (tx) => {
      const [row] = await tx.insert(accomodation_list).values(data).returning();
      await replaceLinks(tx, row.id, links);
      return row;
    });
  },

  /** Updates the columns (when there are any) and replaces whichever link lists are given, in one transaction. */
  async update(id: string, data: Partial<InsertAccomodationList>, links: AccommodationLinkIds = {}) {
    return db.transaction(async (tx) => {
      let row: typeof accomodation_list.$inferSelect | undefined;
      if (Object.keys(data).length > 0) {
        [row] = await tx.update(accomodation_list).set(data).where(eq(accomodation_list.id, id)).returning();
      } else {
        [row] = await tx.select().from(accomodation_list).where(eq(accomodation_list.id, id));
      }
      if (!row) return null;
      await replaceLinks(tx, id, links);
      return row;
    });
  },

  async remove(id: string) {
    await db.delete(accomodation_list).where(eq(accomodation_list.id, id));
  },
};
