import type { PgTable } from 'drizzle-orm/pg-core';

export type CatalogueAction = 'create' | 'update' | 'delete';

export type CatalogueRow = Record<string, unknown>;

/** One shared-catalogue page the Super Admin manages under Data Management. */
export interface CatalogueEntry {
  /** The Data Management page slug, also stored as catalogue_changes.table_key. */
  slug: string;
  label: string;
  /** Path under /api/v2/settings, e.g. /accommodations or /cruise/lines. */
  base: string;
  table: PgTable;
  /** Column property used as the human name of the entry. */
  labelKey: string;
  /** Property holding when the row was added (tags call it createdAt). */
  createdAtKey: 'created_at' | 'createdAt';
  /** False for tables that already fill their own created_at (tags, deletion codes). */
  stampsCreatedAt: boolean;
}

export interface CatalogueTarget {
  entry: CatalogueEntry;
  action: CatalogueAction;
  /** Known up front for update and delete; for create it is read from the response. */
  entityId: string | null;
}

export interface CatalogueActor {
  userId: string | null;
  /** The actor's agency; null for a platform admin outside any agency. */
  orgId: string | null;
}

export type ChangedFields = Record<string, { from: unknown; to: unknown }>;

export interface CatalogueChangeFilters {
  tableKey?: string;
  action?: CatalogueAction;
  orgId?: string;
  from?: Date;
  to?: Date;
  search?: string;
  page: number;
  pageSize: number;
}

export interface CatalogueChangeListItem {
  id: string;
  tableKey: string;
  entityId: string;
  entityLabel: string | null;
  action: CatalogueAction;
  changedFields: ChangedFields | null;
  actorUserId: string | null;
  actorName: string | null;
  orgId: string | null;
  orgName: string | null;
  createdAt: string;
}

export interface CatalogueChangePage {
  rows: CatalogueChangeListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CatalogueStampSide {
  at: string | null;
  byName: string | null;
  orgName: string | null;
}

export interface CatalogueStamp {
  created: CatalogueStampSide;
  updated: CatalogueStampSide;
}
