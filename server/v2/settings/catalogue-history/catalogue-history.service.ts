import { AppError } from '../../utils/error-handler';
import { londonMidnight } from '../../utils/uk-time';
import { catalogueHistoryRepository } from './catalogue-history.repository';
import { AUDIT_COLUMN_KEYS, findCatalogueEntry } from './catalogue-registry';
import type {
  CatalogueAction, CatalogueActor, CatalogueChangeFilters, CatalogueChangePage, CatalogueEntry, CatalogueRow,
  CatalogueStamp, ChangedFields,
} from './catalogue-history.types';


/** {field: {from, to}} for the editable fields whose value really changed. */
export function diffEditableFields(before: CatalogueRow, after: CatalogueRow): ChangedFields {
  const changed: ChangedFields = {};
  for (const key of Object.keys(after)) {
    if (AUDIT_COLUMN_KEYS.has(key)) continue;
    const from = before[key] ?? null;
    const to = after[key] ?? null;
    if (JSON.stringify(from) !== JSON.stringify(to)) changed[key] = { from, to };
  }
  return changed;
}

function labelOf(entry: CatalogueEntry, row: CatalogueRow | null): string | null {
  const v = row?.[entry.labelKey];
  return typeof v === 'string' && v.trim() ? v : null;
}

/** The calendar day after a YYYY-MM-DD date (no time zones involved). */
function nextCalendarDay(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

export interface ListChangesInput {
  tableKey?: string;
  action?: CatalogueAction;
  orgId?: string;
  /** UK calendar days, YYYY-MM-DD, both inclusive. */
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  page: number;
  pageSize: number;
}

export const catalogueHistoryService = {
  /** The row as it is before an update or delete, or null when it cannot be read. */
  async snapshot(slug: string, id: string): Promise<CatalogueRow | null> {
    const entry = findCatalogueEntry(slug);
    return entry ? catalogueHistoryRepository.findRow(entry, id) : null;
  },

  /**
   * Stamps the row and writes one history line after a successful create / update / delete.
   * Runs after the catalogue write has committed and never throws into the caller's request:
   * the history is a record, not a gate (the repositories of the 18 catalogue pages own their
   * own writes, so a shared transaction is not available).
   */
  async recordChange(input: {
    slug: string;
    action: CatalogueAction;
    entityId: string;
    before: CatalogueRow | null;
    actor: CatalogueActor;
  }): Promise<void> {
    const entry = findCatalogueEntry(input.slug);
    if (!entry) return;
    const now = new Date();
    const repo = catalogueHistoryRepository;
    const after = input.action === 'delete' ? null : await repo.findRow(entry, input.entityId);
    if (input.action !== 'delete' && !after) return;

    let changedFields: ChangedFields | null = null;
    if (input.action === 'update' && after) {
      changedFields = input.before ? diffEditableFields(input.before, after) : {};
      if (Object.keys(changedFields).length === 0) return; // nothing really changed: no stamp, no history line
      await repo.stampUpdated(entry, input.entityId, input.actor, now);
    }
    if (input.action === 'create') await repo.stampCreated(entry, input.entityId, input.actor, now);

    const actorName = input.actor.userId ? await repo.findUserName(input.actor.userId) : null;
    await repo.insertChange({
      tableKey: entry.slug,
      entityId: input.entityId,
      entityLabel: labelOf(entry, after ?? input.before),
      action: input.action,
      changedFields,
      actorUserId: input.actor.userId,
      actorName,
      orgId: input.actor.orgId,
    });
  },

  async listChanges(input: ListChangesInput): Promise<CatalogueChangePage> {
    const filters: CatalogueChangeFilters = {
      tableKey: input.tableKey,
      action: input.action,
      orgId: input.orgId,
      from: input.dateFrom ? londonMidnight(input.dateFrom) : undefined,
      // "to" is inclusive: everything before the next UK midnight.
      to: input.dateTo ? londonMidnight(nextCalendarDay(input.dateTo)) : undefined,
      search: input.search?.trim() || undefined,
      page: input.page,
      pageSize: input.pageSize,
    };
    return catalogueHistoryRepository.listChanges(filters);
  },

  /** Added / last-edited details for the rows on one Data Management page. */
  async stamps(slug: string, ids: string[]): Promise<Record<string, CatalogueStamp>> {
    const entry = findCatalogueEntry(slug);
    if (!entry) throw new AppError('Unknown catalogue table', 404);
    return catalogueHistoryRepository.listStamps(entry, ids);
  },
};
