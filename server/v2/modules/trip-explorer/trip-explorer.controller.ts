import type { Request, Response } from "express";
import { TRIP_EXPORT_HEADERS, type TripBulkReassignInput } from "@shared/trip-explorer/trip-explorer.contract";
import { tripExplorerService } from "./trip-explorer.service";
import { parseExportBody, parseExportQuery, parseFiltersQuery, parseItemsQuery, parseSummaryQuery, tripFiltersSchema } from "./trip-explorer.validator";
import { asyncHandler } from "../../utils/async-handler";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";

function sendCsv(res: Response, file: { csv: string; filename: string; rows: number; truncated: boolean }): void {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
  res.setHeader(TRIP_EXPORT_HEADERS.rows, String(file.rows));
  res.setHeader(TRIP_EXPORT_HEADERS.truncated, file.truncated ? "1" : "0");
  res.status(200).send(file.csv);
}

// validate() accepts or refuses the request but does not write parsed values back, so the typed readers run again here.
export const tripExplorerController = {
  getItems: asyncHandler(async (req: Request, res: Response) => {
    const data = await tripExplorerService.getItems(getScope(req), parseItemsQuery(req.query));
    return successResponse(res, data, "Trip Explorer rows retrieved successfully");
  }),

  getSummary: asyncHandler(async (req: Request, res: Response) => {
    const data = await tripExplorerService.getSummary(getScope(req), parseSummaryQuery(req.query));
    return successResponse(res, data, "Trip Explorer summary retrieved successfully");
  }),

  getBoard: asyncHandler(async (req: Request, res: Response) => {
    const data = await tripExplorerService.getBoard(getScope(req), parseFiltersQuery(req.query));
    return successResponse(res, data, "Trip Explorer board retrieved successfully");
  }),

  getCalendar: asyncHandler(async (req: Request, res: Response) => {
    const data = await tripExplorerService.getCalendar(getScope(req), parseFiltersQuery(req.query));
    return successResponse(res, data, "Trip Explorer calendar retrieved successfully");
  }),

  getOptions: asyncHandler(async (req: Request, res: Response) => {
    const data = await tripExplorerService.getOptions(getScope(req));
    return successResponse(res, data, "Trip Explorer options retrieved successfully");
  }),

  exportCsv: asyncHandler(async (req: Request, res: Response) => {
    sendCsv(res, await tripExplorerService.exportCsv(getScope(req), parseExportQuery(req.query)));
  }),

  exportCsvPost: asyncHandler(async (req: Request, res: Response) => {
    sendCsv(res, await tripExplorerService.exportCsv(getScope(req), parseExportBody(req.body)));
  }),

  listViews: asyncHandler(async (req: Request, res: Response) => {
    const data = await tripExplorerService.listViews(getScope(req));
    return successResponse(res, data, "Saved views retrieved successfully");
  }),

  createView: asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as { name: string; filters: unknown };
    const data = await tripExplorerService.createView(getScope(req), { name: body.name, filters: tripFiltersSchema.parse(body.filters) });
    return successResponse(res, data, "View saved", 201);
  }),

  deleteView: asyncHandler(async (req: Request, res: Response) => {
    await tripExplorerService.deleteView(getScope(req), req.params.id as string);
    res.status(204).send();
  }),

  reassign: asyncHandler(async (req: Request, res: Response) => {
    const data = await tripExplorerService.reassign(getScope(req), req.body as TripBulkReassignInput);
    return successResponse(res, data, "Reassign finished");
  }),
};
