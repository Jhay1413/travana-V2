import type { Request, Response } from 'express';
import type { TravelHotelFilter, TravelTypeKind, TravelUsageLevel } from '@shared/travel-data/travel-data.contract';
import { asyncHandler } from '../../utils/async-handler';
import { successResponse } from '../../utils/response';
import { getUserId } from '../../utils/get-user-id';
import { travelDataService } from './travel-data.service';
import type { TravelViewer } from './travel-data.types';

/** An agency (or a platform admin acting inside one) counts its own agency; a platform admin outside any agency counts everything. */
export function viewerOf(req: Request): TravelViewer {
  const roles = req.orgRoles && req.orgRoles.length > 0 ? req.orgRoles : [req.orgRole ?? ''];
  return { orgId: req.orgId ? req.orgId : null, isPlatform: roles.includes('platform_admin') };
}

const num = (v: unknown): number | undefined => (v === undefined ? undefined : Number(v));
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

export const travelDataController = {
  overview: asyncHandler(async (req: Request, res: Response) =>
    successResponse(res, await travelDataService.overview(viewerOf(req)), 'Travel data overview')),

  places: asyncHandler(async (req: Request, res: Response) =>
    successResponse(res, await travelDataService.places(String(req.query.countryId), viewerOf(req)), 'Places retrieved')),

  resortHotels: asyncHandler(async (req: Request, res: Response) =>
    successResponse(
      res,
      await travelDataService.hotels(
        { resortId: String(req.params.id), search: str(req.query.search), page: num(req.query.page), pageSize: num(req.query.pageSize) },
        viewerOf(req),
      ),
      'Hotels retrieved',
    )),

  hotels: asyncHandler(async (req: Request, res: Response) =>
    successResponse(
      res,
      await travelDataService.hotels(
        {
          filter: str(req.query.filter) as TravelHotelFilter | undefined,
          search: str(req.query.search),
          countryId: str(req.query.countryId),
          page: num(req.query.page),
          pageSize: num(req.query.pageSize),
        },
        viewerOf(req),
      ),
      'Hotels retrieved',
    )),

  search: asyncHandler(async (req: Request, res: Response) =>
    successResponse(res, await travelDataService.search(String(req.query.q ?? '')), 'Search results')),

  types: asyncHandler(async (req: Request, res: Response) =>
    successResponse(res, await travelDataService.types(req.params.kind as TravelTypeKind, viewerOf(req)), 'Types retrieved')),

  usage: asyncHandler(async (req: Request, res: Response) =>
    successResponse(res, await travelDataService.usageDetail(req.params.level as TravelUsageLevel, String(req.params.id), viewerOf(req)), 'Usage retrieved')),

  exportCsv: asyncHandler(async (_req: Request, res: Response) => {
    const csv = await travelDataService.exportCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="travel-data.csv"');
    res.status(200).send(csv);
  }),

  importCsv: asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as { csv: string; commit: boolean };
    const result = await travelDataService.importCsv(body.csv, body.commit, {
      userId: getUserId(req),
      orgId: req.orgId ? req.orgId : null,
    });
    return successResponse(res, result, result.committed ? 'Import complete' : 'Import preview');
  }),
};
