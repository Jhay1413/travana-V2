import { and, eq, sql, type SQL } from 'drizzle-orm';
import { db } from '../../config/database';
import { accomodation_list, board_basis, country, destination, resorts, room_type } from '@shared/schema';

export type HiddenCheckKind = 'country' | 'destination' | 'resort' | 'hotel' | 'board-basis' | 'room-types';

/** Same normalisation as the Import Deal matcher: trimmed, single-spaced, case-insensitive. */
export function normaliseForMatch(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

const norm = (col: SQL | { name: string }): SQL => sql`lower(regexp_replace(trim(${col}), '\\s+', ' ', 'g'))`;

interface VisibilityRow extends Record<string, unknown> {
  visible: boolean;
}

export const travelHiddenRepository = {
  /**
   * Visibility (true = offered to agents) of every row with this name under the same parent. A row is visible only
   * when it AND every ancestor above it is active. `parentId` null/undefined matches under any parent.
   */
  async matchVisibility(kind: HiddenCheckKind, name: string, parentId?: string | null): Promise<boolean[]> {
    const wanted = normaliseForMatch(name);
    if (!wanted) return [];
    let rows: VisibilityRow[];
    if (kind === 'country') {
      rows = await db.select({ visible: country.is_active }).from(country).where(sql`${norm(country.country_name)} = ${wanted}`);
    } else if (kind === 'board-basis') {
      rows = await db.select({ visible: board_basis.is_active }).from(board_basis).where(sql`${norm(board_basis.type)} = ${wanted}`);
    } else if (kind === 'room-types') {
      rows = await db.select({ visible: room_type.is_active }).from(room_type).where(sql`${norm(room_type.name)} = ${wanted}`);
    } else if (kind === 'destination') {
      const where: SQL[] = [sql`${norm(destination.name)} = ${wanted}`];
      if (parentId) where.push(eq(destination.country_id, parentId));
      rows = await db
        .select({ visible: sql<boolean>`(${destination.is_active} AND coalesce(${country.is_active}, true))` })
        .from(destination)
        .leftJoin(country, eq(destination.country_id, country.id))
        .where(and(...where));
    } else if (kind === 'resort') {
      const where: SQL[] = [sql`${norm(resorts.name)} = ${wanted}`];
      if (parentId) where.push(eq(resorts.destination_id, parentId));
      rows = await db
        .select({ visible: sql<boolean>`(${resorts.is_active} AND coalesce(${destination.is_active}, true) AND coalesce(${country.is_active}, true))` })
        .from(resorts)
        .leftJoin(destination, eq(resorts.destination_id, destination.id))
        .leftJoin(country, eq(destination.country_id, country.id))
        .where(and(...where));
    } else {
      const where: SQL[] = [sql`${norm(accomodation_list.name)} = ${wanted}`];
      if (parentId) where.push(eq(accomodation_list.resorts_id, parentId));
      rows = await db
        .select({
          visible: sql<boolean>`(${accomodation_list.is_active} AND coalesce(${resorts.is_active}, true) AND coalesce(${destination.is_active}, true) AND coalesce(${country.is_active}, true))`,
        })
        .from(accomodation_list)
        .leftJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
        .leftJoin(destination, eq(resorts.destination_id, destination.id))
        .leftJoin(country, eq(destination.country_id, country.id))
        .where(and(...where));
    }
    return rows.map((r) => r.visible === true);
  },
};
