import { db } from '../../config/database';
import { airport, country, destination, destination_airport, type InsertDestination } from '@shared/schema';
import { sql, ilike, or, eq, asc, inArray } from 'drizzle-orm';

function parsePagination(query: Record<string, unknown>) {
  const page = Math.max(1, parseInt(query.page as string) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit as string) || 25));
  const search = ((query.search as string) || '').trim();
  const offset = (page - 1) * limit;
  return { page, limit, search, offset };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function replaceAirports(tx: Tx, destinationId: string, airportIds: string[]): Promise<void> {
  await tx.delete(destination_airport).where(eq(destination_airport.destination_id, destinationId));
  const unique = [...new Set(airportIds)];
  if (unique.length > 0) {
    await tx.insert(destination_airport).values(unique.map((airport_id) => ({ destination_id: destinationId, airport_id })));
  }
}

export const destinationSettingsRepository = {
  parsePagination,

  async findAll(query: Record<string, unknown>) {
    const { page, limit, search, offset } = parsePagination(query);
    const where = search
      ? or(ilike(destination.name, `%${search}%`), ilike(destination.type, `%${search}%`))
      : undefined;
    const [{ count }] = await db.select({ count: sql<number>`count(*)` }).from(destination).where(where);
    const rows = await db
      .select({
        id: destination.id,
        name: destination.name,
        type: destination.type,
        country_id: destination.country_id,
        is_active: destination.is_active,
        country_name: country.country_name,
      })
      .from(destination)
      .leftJoin(country, eq(destination.country_id, country.id))
      .where(where)
      .orderBy(asc(destination.name))
      .limit(limit)
      .offset(offset);
    return { rows, total: Number(count), page, limit, totalPages: Math.ceil(Number(count) / limit) };
  },

  async airportIds(destinationId: string): Promise<string[]> {
    const rows = await db.select({ id: destination_airport.airport_id }).from(destination_airport).where(eq(destination_airport.destination_id, destinationId));
    return rows.map((r) => r.id).sort();
  },

  /** How many of these ids are real airports (used to reject unknown ids with a 400 instead of a database error). */
  async countAirports(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(airport).where(inArray(airport.id, ids));
    return Number(n);
  },

  async findById(id: string) {
    const [row] = await db.select().from(destination).where(eq(destination.id, id));
    return row || null;
  },

  async create(data: InsertDestination, airportIds?: string[]) {
    return db.transaction(async (tx) => {
      const [row] = await tx.insert(destination).values(data).returning();
      if (airportIds) await replaceAirports(tx, row.id, airportIds);
      return row;
    });
  },

  /** Updates the columns (when there are any) and, when `airportIds` is given, replaces the airport links, in one transaction. */
  async update(id: string, data: Partial<InsertDestination>, airportIds?: string[]) {
    return db.transaction(async (tx) => {
      let row: typeof destination.$inferSelect | undefined;
      if (Object.keys(data).length > 0) {
        [row] = await tx.update(destination).set(data).where(eq(destination.id, id)).returning();
      } else {
        [row] = await tx.select().from(destination).where(eq(destination.id, id));
      }
      if (!row) return null;
      if (airportIds) await replaceAirports(tx, id, airportIds);
      return row;
    });
  },

  async remove(id: string) {
    await db.delete(destination).where(eq(destination.id, id));
  },
};
