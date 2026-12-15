import type { Request, Response, NextFunction } from 'express';
import { getUserId } from '../../../utils/get-user-id';
import { catalogueHistoryService } from './catalogue-history.service';
import { resolveCatalogueTarget } from './catalogue-registry';
import type { CatalogueRow } from './catalogue-history.types';

function createdId(body: unknown): string | null {
  try {
    const parsed = (typeof body === 'string' ? JSON.parse(body) : body) as { data?: { id?: unknown } } | null;
    const id = parsed?.data?.id;
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}

/**
 * Records every create / edit / delete of a shared catalogue row (who, which agency, what changed).
 * Mounted after the write guard, so only allowed writes get here. `pathPrefix` maps a router mounted
 * elsewhere (e.g. /api/v2/airports) onto its /settings path. The response is held back until the
 * history line is written (so the next read sees it); a failure there is logged and never changes
 * the response the user gets.
 */
export function createCatalogueRecorder(pathPrefix = '') {
  return function catalogueRecorder(req: Request, res: Response, next: NextFunction): void {
    const target = resolveCatalogueTarget(req.method, pathPrefix + req.path);
    if (!target) {
      next();
      return;
    }
    const actor = { userId: getUserId(req), orgId: req.orgId ? req.orgId : null };

    const before: Promise<CatalogueRow | null> =
      target.action === 'create' || !target.entityId
        ? Promise.resolve(null)
        : catalogueHistoryService.snapshot(target.entry.slug, target.entityId).catch(() => null);

    void before.then((snapshot) => {
      const originalSend = res.send.bind(res);
      res.send = (body?: unknown): Response => {
        res.send = originalSend;
        const ok = res.statusCode >= 200 && res.statusCode < 300;
        const entityId = target.action === 'create' ? createdId(body) : target.entityId;
        if (!ok || !entityId) return originalSend(body);
        catalogueHistoryService
          .recordChange({ slug: target.entry.slug, action: target.action, entityId, before: snapshot, actor })
          .catch((err: unknown) => console.error('[catalogue-history] could not record change', err))
          .finally(() => originalSend(body));
        return res;
      };
      next();
    });
  };
}

/** For the /settings router, where req.path is already relative to /settings. */
export const catalogueRecorder = createCatalogueRecorder();
