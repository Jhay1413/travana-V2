export type CatalogueAction = "create" | "update" | "delete";

export interface CatalogueChange {
  id: string;
  tableKey: string;
  entityId: string;
  entityLabel: string | null;
  action: CatalogueAction;
  changedFields: Record<string, { from: unknown; to: unknown }> | null;
  actorUserId: string | null;
  actorName: string | null;
  orgId: string | null;
  orgName: string | null;
  createdAt: string;
}

export interface CatalogueChangePage {
  rows: CatalogueChange[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CatalogueTableOption {
  slug: string;
  label: string;
}

export interface CatalogueChangeFilters {
  tableKey: string;
  action: CatalogueAction | "";
  orgId: string;
  dateFrom: string;
  dateTo: string;
  search: string;
  page: number;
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

export const CATALOGUE_PAGE_SIZE = 25;
