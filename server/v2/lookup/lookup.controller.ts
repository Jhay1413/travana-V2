import type { Request, Response } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { lookupService } from './lookup.service';
import { parseIdsParam } from './lookup.validator';

const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const int = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? parseInt(v, 10) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const ok = (res: Response, data: unknown) => res.json({ success: true, data });

export const lookupController = {
  countries: asyncHandler(async (req: Request, res: Response) =>
    ok(res, await lookupService.getCountries({ ids: parseIdsParam(req.query.ids) }))),

  destinations: asyncHandler(async (req: Request, res: Response) =>
    ok(res, await lookupService.getDestinations({
      ids: parseIdsParam(req.query.ids),
      countryId: str(req.query.countryId),
      search: str(req.query.search),
      limit: int(req.query.limit),
    }))),

  resorts: asyncHandler(async (req: Request, res: Response) =>
    ok(res, await lookupService.getResorts({
      ids: parseIdsParam(req.query.ids),
      destinationId: str(req.query.destinationId),
      countryId: str(req.query.countryId),
      search: str(req.query.search),
      limit: int(req.query.limit),
    }))),

  accommodations: asyncHandler(async (req: Request, res: Response) =>
    ok(res, await lookupService.getAccommodations({
      ids: parseIdsParam(req.query.ids),
      resortId: str(req.query.resortId),
      destinationId: str(req.query.destinationId),
      countryId: str(req.query.countryId),
      search: str(req.query.search),
      limit: int(req.query.limit),
    }))),

  boardBasis: asyncHandler(async (req: Request, res: Response) =>
    ok(res, await lookupService.getBoardBasis({ ids: parseIdsParam(req.query.ids) }))),

  parks: asyncHandler(async (req: Request, res: Response) => ok(res, await lookupService.getParks(str(req.query.parkId)))),

  lodges: asyncHandler(async (req: Request, res: Response) => ok(res, await lookupService.getLodges(str(req.query.parkId)))),

  packageTypes: asyncHandler(async (req: Request, res: Response) =>
    ok(res, await lookupService.getPackageTypes({ ids: parseIdsParam(req.query.ids) }))),

  accommodationTypes: asyncHandler(async (_req: Request, res: Response) => ok(res, await lookupService.getAccommodationTypes())),

  cottages: asyncHandler(async (_req: Request, res: Response) => ok(res, await lookupService.getCottages())),

  roomTypes: asyncHandler(async (req: Request, res: Response) =>
    ok(res, await lookupService.getRoomTypes({ ids: parseIdsParam(req.query.ids) }))),

  accommodationImages: asyncHandler(async (req: Request, res: Response) => {
    const accommodationId = str(req.query.accommodationId);
    return ok(res, accommodationId ? await lookupService.getAccommodationImages(accommodationId) : []);
  }),

  lodgeImages: asyncHandler(async (req: Request, res: Response) => {
    const lodgeId = str(req.query.lodgeId);
    return ok(res, lodgeId ? await lookupService.getLodgeImages(lodgeId) : []);
  }),

  cruiseLines: asyncHandler(async (_req: Request, res: Response) => ok(res, await lookupService.getCruiseLines())),

  ships: asyncHandler(async (req: Request, res: Response) => ok(res, await lookupService.getShips(str(req.query.cruiseLineId)))),

  cruiseItineraries: asyncHandler(async (req: Request, res: Response) => {
    const shipId = str(req.query.shipId);
    return ok(res, shipId ? await lookupService.getCruiseItineraries(shipId) : []);
  }),
};
