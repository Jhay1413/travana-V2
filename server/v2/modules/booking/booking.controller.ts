import { Request, Response } from "express";
import { bookingService } from "./booking.service";
import { successResponse } from "../../utils/response";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";

export const bookingController = {
  listBookings: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const bookings = await bookingService.listBookings(scope);
    return successResponse(res, bookings, "Bookings retrieved successfully");
  }),

  getBookingById: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const b = await bookingService.getBookingWithDetails(id, scope);
    return successResponse(res, b, "Booking retrieved successfully");
  }),

  getBookingByTransactionId: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const transactionId = req.params.transactionId as string;
    const b = await bookingService.getBookingByTransactionId(transactionId, scope);
    return successResponse(res, b, "Booking retrieved successfully");
  }),

  convertQuoteToBooking: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.quoteId as string;
    // The validator guarantees non-empty strings; validate() does not write the trimmed values back.
    const haysRef = String(req.body.haysRef).trim();
    const supplierRef = String(req.body.supplierRef).trim();
    const b = await bookingService.convertQuoteToBooking(quoteId, haysRef, supplierRef, scope, {
      confirmSeparateDeal: req.body.confirmSeparateDeal === true,
    });
    return successResponse(res, b, "Quote converted to booking successfully", 201);
  }),

  createBooking: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const b = await bookingService.createBooking(req.body, scope);
    return successResponse(res, b, "Booking created successfully", 201);
  }),

  updateBooking: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const b = await bookingService.updateBooking(id, req.body, scope);
    return successResponse(res, b, "Booking updated successfully");
  }),

  deleteBooking: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    await bookingService.deleteBooking(id, scope);
    res.status(204).send();
  }),

  addFlight: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const bookingId = req.params.id as string;
    const flight = await bookingService.addFlight(bookingId, req.body, scope);
    return successResponse(res, flight, "Flight added", 201);
  }),

  removeFlight: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const bookingId = req.params.id as string;
    const flightId = req.params.flightId as string;
    await bookingService.removeFlight(bookingId, flightId, scope);
    res.status(204).send();
  }),

  addAccommodation: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const bookingId = req.params.id as string;
    const accommodation = await bookingService.addAccommodation(bookingId, req.body, scope);
    return successResponse(res, accommodation, "Accommodation added", 201);
  }),

  removeAccommodation: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const bookingId = req.params.id as string;
    const accommodationId = req.params.accommodationId as string;
    await bookingService.removeAccommodation(bookingId, accommodationId, scope);
    res.status(204).send();
  }),

  getBookingTags: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const tags = await bookingService.getBookingTags(id, scope);
    return successResponse(res, tags, "Booking tags retrieved");
  }),

  updateBookingTags: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const { tags } = req.body;
    if (!Array.isArray(tags)) {
      return res.status(400).json({ error: "tags must be an array of tag names" });
    }
    const updated = await bookingService.updateBookingTags(id, tags, scope);
    return successResponse(res, updated, "Booking tags updated");
  }),
};
