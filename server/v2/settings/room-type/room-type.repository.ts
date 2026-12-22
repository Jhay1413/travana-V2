import { db } from '../../config/database';
import { room_type, type InsertRoomType } from '@shared/schema';
import { sql, ilike, eq, asc } from 'drizzle-orm';

function parsePagination(query: Record<string, unknown>) {
  const page = Math.max(1, parseInt(query.page as string) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit as string) || 25));
  const search = ((query.search as string) || '').trim();
  const offset = (page - 1) * limit;
  return { page, limit, search, offset };
}

export const roomTypeSettingsRepository = {
  async findAll(query: Record<string, unknown>) {
    const { page, limit, search, offset } = parsePagination(query);
    const where = search ? ilike(room_type.name, `%${search}%`) : undefined;
    const [{ count }] = await db.select({ count: sql<number>`count(*)` }).from(room_type).where(where);
    const rows = await db.select().from(room_type).where(where).orderBy(asc(room_type.name)).limit(limit).offset(offset);
    return { rows, total: Number(count), page, limit, totalPages: Math.ceil(Number(count) / limit) };
  },

  async findById(id: string) {
    const [row] = await db.select().from(room_type).where(eq(room_type.id, id));
    return row || null;
  },

  async create(data: InsertRoomType) {
    const [row] = await db.insert(room_type).values(data).returning();
    return row;
  },

  async update(id: string, data: Partial<InsertRoomType>) {
    if (Object.keys(data).length === 0) return roomTypeSettingsRepository.findById(id);
    const [row] = await db.update(room_type).set(data).where(eq(room_type.id, id)).returning();
    return row || null;
  },

  async remove(id: string) {
    await db.delete(room_type).where(eq(room_type.id, id));
  },
};
