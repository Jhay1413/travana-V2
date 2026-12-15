import type { Request, Response } from 'express';
import { asyncHandler } from '../../../utils/async-handler';
import { successResponse } from '../../../utils/response';
import { catalogueHistoryService } from './catalogue-history.service';
import { CATALOGUE_ENTRIES } from './catalogue-registry';
import type { CatalogueAction } from './catalogue-history.types';

export const catalogueHistoryController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const q = req.query as Record<string, string | undefined>;
    const result = await catalogueHistoryService.listChanges({
      tableKey: q.tableKey,
      action: q.action as CatalogueAction | undefined,
      orgId: q.orgId,
      dateFrom: q.dateFrom,
      dateTo: q.dateTo,
      search: q.search,
      page: Number(q.page ?? 1),
      pageSize: Number(q.pageSize ?? 25),
    });
    return successResponse(res, result, 'Catalogue changes retrieved');
  }),

  tables: asyncHandler(async (_req: Request, res: Response) => {
    return successResponse(res, CATALOGUE_ENTRIES.map((e) => ({ slug: e.slug, label: e.label })), 'Catalogue tables retrieved');
  }),

  stamps: asyncHandler(async (req: Request, res: Response) => {
    const q = req.query as { tableKey: string; ids: string };
    const ids = q.ids.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 100);
    const result = await catalogueHistoryService.stamps(q.tableKey, ids);
    return successResponse(res, result, 'Catalogue stamps retrieved');
  }),
};
