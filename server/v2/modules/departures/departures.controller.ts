import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { departuresService } from "./departures.service";
import type { BalancesPageQuery, FacetsQuery, ListQuery, PatchCheckBody, SummaryQuery, TicketsPageQuery } from "./departures.validator";

const toNumber = (v: string | undefined): number | undefined => (v === undefined ? undefined : Number(v));

export const departuresController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const { from, to, branchId, limit } = req.query as unknown as ListQuery;
    const data = await departuresService.list(getScope(req), from, to, undefined, branchId, limit === undefined ? undefined : Number(limit));
    return successResponse(res, data, "Departures retrieved successfully");
  }),

  summary: asyncHandler(async (req: Request, res: Response) => {
    // validate() does not write parsed values back, so convert here.
    const { days, branchId } = req.query as unknown as SummaryQuery;
    const data = await departuresService.summary(
      getScope(req),
      days === undefined ? undefined : Number(days),
      undefined,
      branchId,
    );
    return successResponse(res, data, "Departure summary retrieved successfully");
  }),

  ticketsPage: asyncHandler(async (req: Request, res: Response) => {
    // validate() does not write parsed values back, so convert here.
    const { show, q, operator, branchId, page, pageSize } = req.query as unknown as TicketsPageQuery;
    const data = await departuresService.ticketsPage(getScope(req), {
      show, q, operator, branchId, page: toNumber(page), pageSize: toNumber(pageSize),
    });
    return successResponse(res, data, "Tickets retrieved successfully");
  }),

  balancesPage: asyncHandler(async (req: Request, res: Response) => {
    const { show, q, supplier, branchId, page, pageSize } = req.query as unknown as BalancesPageQuery;
    const data = await departuresService.balancesPage(getScope(req), {
      show, q, supplier, branchId, page: toNumber(page), pageSize: toNumber(pageSize),
    });
    return successResponse(res, data, "Balances retrieved successfully");
  }),

  facets: asyncHandler(async (req: Request, res: Response) => {
    const { branchId } = req.query as unknown as FacetsQuery;
    const data = await departuresService.facets(getScope(req), branchId);
    return successResponse(res, data, "Departure facets retrieved successfully");
  }),

  setCheck: asyncHandler(async (req: Request, res: Response) => {
    const { key, value } = req.body as PatchCheckBody;
    const data = await departuresService.setCheck(getScope(req), String(req.params.bookingId), key, value);
    return successResponse(res, data, "Departure check updated successfully");
  }),
};
