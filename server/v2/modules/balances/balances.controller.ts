import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { isellCheckRequestService } from "../isell-check/isell-check-request.service";
import { balancesService } from "./balances.service";
import type {
  BulkRemindersBody,
  EditPaymentBody,
  ListQuery,
  MoveDueDateBody,
  RecordPaymentBody,
  SendReminderBody,
  SummaryQuery,
} from "./balances.validator";

const bookingId = (req: Request): string => String(req.params.bookingId);
const paymentId = (req: Request): string => String(req.params.paymentId);

export const balancesController = {
  /** Preview of "Check unpaid in iSell": the counts, nothing queued. */
  isellCheckAllPreview: asyncHandler(async (req: Request, res: Response) => {
    const data = await isellCheckRequestService.requestAllUnpaid(getScope(req), { dryRun: true });
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "iSell check preview retrieved successfully");
  }),

  /** "Check unpaid in iSell": queues every owing booking in the caller's scope for the iSell reader. */
  isellCheckAll: asyncHandler(async (req: Request, res: Response) => {
    const data = await isellCheckRequestService.requestAllUnpaid(getScope(req), { dryRun: false });
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "The checks have been queued", 201);
  }),

  summary: asyncHandler(async (req: Request, res: Response) => {
    const data = await balancesService.summary(getScope(req), req.query as unknown as SummaryQuery);
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Balances summary retrieved successfully");
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const data = await balancesService.list(getScope(req), req.query as unknown as ListQuery);
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Balances retrieved successfully");
  }),

  detail: asyncHandler(async (req: Request, res: Response) => {
    const data = await balancesService.detail(getScope(req), bookingId(req));
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Balance retrieved successfully");
  }),

  recordPayment: asyncHandler(async (req: Request, res: Response) => {
    const data = await balancesService.recordPayment(getScope(req), bookingId(req), req.body as RecordPaymentBody);
    return successResponse(res, data, "Payment recorded", 201);
  }),

  editPayment: asyncHandler(async (req: Request, res: Response) => {
    const data = await balancesService.editPayment(getScope(req), bookingId(req), paymentId(req), req.body as EditPaymentBody);
    return successResponse(res, data, "Payment updated");
  }),

  deletePayment: asyncHandler(async (req: Request, res: Response) => {
    const data = await balancesService.deletePayment(getScope(req), bookingId(req), paymentId(req));
    return successResponse(res, data, "Payment deleted");
  }),

  moveDueDate: asyncHandler(async (req: Request, res: Response) => {
    const data = await balancesService.moveDueDate(getScope(req), bookingId(req), req.body as MoveDueDateBody);
    return successResponse(res, data, "Due date moved");
  }),

  sendReminder: asyncHandler(async (req: Request, res: Response) => {
    const data = await balancesService.sendReminder(getScope(req), bookingId(req), req.body as SendReminderBody);
    return successResponse(res, data, "Reminder processed");
  }),

  bulkReminders: asyncHandler(async (req: Request, res: Response) => {
    const data = await balancesService.bulkReminders(getScope(req), req.body as BulkRemindersBody);
    return successResponse(res, data, "Reminders processed");
  }),

  undoLegacyPaid: asyncHandler(async (req: Request, res: Response) => {
    const data = await balancesService.undoLegacyPaid(getScope(req), bookingId(req));
    return successResponse(res, data, "Paid mark undone");
  }),

  bookingPayments: asyncHandler(async (req: Request, res: Response) => {
    const data = await balancesService.bookingPayments(getScope(req), bookingId(req));
    res.setHeader("Cache-Control", "no-store");
    return successResponse(res, data, "Booking payments retrieved successfully");
  }),
};
