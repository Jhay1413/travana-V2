import { currentActivityRequest } from '../../modules/activity-log/activity-log.request-context';
import { catalogueHistoryService } from './catalogue-history.service';
import type { CatalogueActor } from './catalogue-history.types';

/**
 * For catalogue rows created OUTSIDE the settings routes (the JSON mapper, cruise extras typed into a
 * quote, tags typed into a quote): stamps the rows (created_by, created_org_id) and writes one 'create'
 * history line each. Call it from a service after the insert committed.
 *
 * The actor defaults to the request being served. Fire-and-forget: it returns at once and a failure is
 * only logged, so the history can never fail or slow the request that created the row.
 */
export function recordCatalogueCreates(slug: string, entityIds: string[], actor?: CatalogueActor): void {
  const ids = [...new Set(entityIds.filter(Boolean))];
  if (ids.length === 0) return;
  try {
    const ambient = currentActivityRequest();
    const who: CatalogueActor = actor ?? { userId: ambient?.userId ?? null, orgId: ambient?.orgId ?? null };
    for (const entityId of ids) {
      catalogueHistoryService
        .recordChange({ slug, action: 'create', entityId, before: null, actor: who })
        .catch((err: unknown) => console.error('[catalogue-history] could not record create', err));
    }
  } catch (err) {
    console.error('[catalogue-history] could not record create', err);
  }
}
