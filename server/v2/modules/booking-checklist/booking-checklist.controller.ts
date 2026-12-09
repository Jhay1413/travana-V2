import type { Request, Response } from "express";
import type { ChecklistStepActionBody, SetBookingPassengersBody } from "@shared/booking-checklist";
import { asyncHandler } from "../../utils/async-handler";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";
import { bookingChecklistService } from "./booking-checklist.service";

export const bookingChecklistController = {
  listForClient: asyncHandler(async (req: Request, res: Response) => {
    const data = await bookingChecklistService.listForClient(String(req.params.clientId), getScope(req));
    return successResponse(res, data, "Booking checklists retrieved successfully");
  }),

  setPassengers: asyncHandler(async (req: Request, res: Response) => {
    const data = await bookingChecklistService.setPassengers(String(req.params.bookingId), req.body as SetBookingPassengersBody, getScope(req));
    return successResponse(res, data, "Booking passengers updated successfully");
  }),

  applyStep: asyncHandler(async (req: Request, res: Response) => {
    const data = await bookingChecklistService.applyStep(String(req.params.bookingId), req.body as ChecklistStepActionBody, getScope(req));
    return successResponse(res, data, "Checklist step updated successfully");
  }),
};
