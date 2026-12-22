import { and, desc, eq, gte, inArray, lt, sql, getTableColumns } from 'drizzle-orm';
import { alias, type PgColumn, type PgTable, type PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { db } from '../../../config/database';
import {
  accommodation_board_basis, accommodation_room_type, catalogueChanges, destination_airport, organization, user,
} from '@shared/schema';
import { escapeLike } from '../../utils/escape-like';
import type {
  CatalogueAction, CatalogueActor, CatalogueChangeFilters, CatalogueChangeListItem, CatalogueChangePage,
  CatalogueEntry, CatalogueRow, CatalogueStamp, ChangedFields,
} from './catalogue-history.types';

function column(entry: CatalogueEntry, key: string): PgColumn {
  const col = (getTableColumns(entry.table) as Record<string, PgColumn | undefined>)[key];
  if (!col) throw new Error(`Catalogue table ${entry.slug} has no column ${key}`);
  return col;
}

export interface NewCatalogueChange {
  tableKey: string;
  entityId: string;
  entityLabel: string | null;
  action: CatalogueAction;
  changedFields: ChangedFields | null;
  actorUserId: string | null;
  actorName: string | null;
  orgId: string | null;
}

export const catalogueHistoryRepository = {
  /**
   * The whole row as the database holds it, or null when it does not exist. Destinations and hotels also carry
   * their link id lists (airport_ids / board_basis_ids / room_type_ids, sorted) so that changing only the links
   * still shows up as an edit in the change log.
   */
  async findRow(entry: CatalogueEntry, id: string): Promise<CatalogueRow | null> {
    const rows = await db.select().from(entry.table).where(eq(column(entry, 'id'), id)).limit(1);
    const row = (rows[0] as CatalogueRow | undefined) ?? null;
    if (!row) return null;
    const ids = async (table: PgTable, ownerCol: PgColumn, valueCol: PgColumn): Promise<string[]> => {
      const links = await db.select({ v: valueCol }).from(table).where(eq(ownerCol, id));
      return links.map((l) => String(l.v)).sort();
    };
    if (entry.slug === 'destinations') {
      return { ...row, airport_ids: await ids(destination_airport, destination_airport.destination_id, destination_airport.airport_id) };
    }
    if (entry.slug === 'accommodation-list') {
      const [board_basis_ids, room_type_ids] = await Promise.all([
        ids(accommodation_board_basis, accommodation_board_basis.accommodation_id, accommodation_board_basis.board_basis_id),
        ids(accommodation_room_type, accommodation_room_type.accommodation_id, accommodation_room_type.room_type_id),
      ]);
      return { ...row, board_basis_ids, room_type_ids };
    }
    return row;
  },

  async stampCreated(entry: CatalogueEntry, id: string, actor: CatalogueActor, now: Date): Promise<void> {
    const values: PgUpdateSetSource<PgTable> = entry.stampsCreatedAt
      ? { created_by: actor.userId, created_org_id: actor.orgId, created_at: now }
      : { created_by: actor.userId, created_org_id: actor.orgId };
    await db.update(entry.table).set(values).where(eq(column(entry, 'id'), id));
  },

  async stampUpdated(entry: CatalogueEntry, id: string, actor: CatalogueActor, now: Date): Promise<void> {
    const values: PgUpdateSetSource<PgTable> = { updated_at: now, updated_by: actor.userId };
    await db
      .update(entry.table)
      .set(values)
      .where(eq(column(entry, 'id'), id));
  },

  async findUserName(userId: string): Promise<string | null> {
    const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
    return row?.name ?? null;
  },

  async insertChange(change: NewCatalogueChange): Promise<void> {
    await db.insert(catalogueChanges).values(change);
  },

  async listChanges(f: CatalogueChangeFilters): Promise<CatalogueChangePage> {
    const conditions = [
      f.tableKey ? eq(catalogueChanges.tableKey, f.tableKey) : undefined,
      f.action ? eq(catalogueChanges.action, f.action) : undefined,
      f.orgId ? eq(catalogueChanges.orgId, f.orgId) : undefined,
      f.from ? gte(catalogueChanges.createdAt, f.from) : undefined,
      f.to ? lt(catalogueChanges.createdAt, f.to) : undefined,
      f.search ? sql`${catalogueChanges.entityLabel} ILIKE ${`%${escapeLike(f.search)}%`} ESCAPE '\\'` : undefined,
    ].filter((c): c is NonNullable<typeof c> => c !== undefined);
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ count }] = await db.select({ count: sql<number>`count(*)` }).from(catalogueChanges).where(where);
    const rows = await db
      .select({
        id: catalogueChanges.id,
        tableKey: catalogueChanges.tableKey,
        entityId: catalogueChanges.entityId,
        entityLabel: catalogueChanges.entityLabel,
        action: catalogueChanges.action,
        changedFields: catalogueChanges.changedFields,
        actorUserId: catalogueChanges.actorUserId,
        actorName: catalogueChanges.actorName,
        orgId: catalogueChanges.orgId,
        orgName: organization.name,
        createdAt: catalogueChanges.createdAt,
      })
      .from(catalogueChanges)
      .leftJoin(organization, eq(catalogueChanges.orgId, organization.id))
      .where(where)
      .orderBy(desc(catalogueChanges.createdAt))
      .limit(f.pageSize)
      .offset((f.page - 1) * f.pageSize);

    const items: CatalogueChangeListItem[] = rows.map((r) => ({
      ...r,
      action: r.action as CatalogueAction,
      changedFields: (r.changedFields as ChangedFields | null) ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
    return { rows: items, total: Number(count), page: f.page, pageSize: f.pageSize };
  },

  /** Added / last-edited details for a page of rows, straight from the stamp columns. */
  async listStamps(entry: CatalogueEntry, ids: string[]): Promise<Record<string, CatalogueStamp>> {
    if (ids.length === 0) return {};
    const creator = alias(user, 'creator');
    const editor = alias(user, 'editor');
    const createdOrg = alias(organization, 'created_org');
    const idCol = column(entry, 'id');
    const rows = await db
      .select({
        id: idCol,
        createdAt: column(entry, entry.createdAtKey),
        updatedAt: column(entry, 'updated_at'),
        creatorName: creator.name,
        editorName: editor.name,
        orgName: createdOrg.name,
      })
      .from(entry.table)
      .leftJoin(creator, eq(column(entry, 'created_by'), creator.id))
      .leftJoin(editor, eq(column(entry, 'updated_by'), editor.id))
      .leftJoin(createdOrg, eq(column(entry, 'created_org_id'), createdOrg.id))
      .where(inArray(idCol, ids));

    // The editor's agency is not stored on the row; the latest 'update' change holds it.
    const lastUpdates = await db
      .select({ entityId: catalogueChanges.entityId, orgName: organization.name, at: sql<Date>`max(${catalogueChanges.createdAt})` })
      .from(catalogueChanges)
      .leftJoin(organization, eq(catalogueChanges.orgId, organization.id))
      .where(and(eq(catalogueChanges.tableKey, entry.slug), eq(catalogueChanges.action, 'update'), inArray(catalogueChanges.entityId, ids)))
      .groupBy(catalogueChanges.entityId, organization.name);
    const editorOrg = new Map<string, string | null>();
    const editorAt = new Map<string, number>();
    for (const u of lastUpdates) {
      const t = new Date(u.at).getTime();
      if (t >= (editorAt.get(u.entityId) ?? 0)) {
        editorAt.set(u.entityId, t);
        editorOrg.set(u.entityId, u.orgName ?? null);
      }
    }

    const iso = (v: unknown): string | null => (v ? new Date(v as string | Date).toISOString() : null);
    const out: Record<string, CatalogueStamp> = {};
    for (const r of rows) {
      const id = String(r.id);
      out[id] = {
        created: { at: iso(r.createdAt), byName: r.creatorName ?? null, orgName: r.orgName ?? null },
        updated: { at: iso(r.updatedAt), byName: r.editorName ?? null, orgName: editorOrg.get(id) ?? null },
      };
    }
    return out;
  },
};
