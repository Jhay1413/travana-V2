import { Router } from "express";
import { noResponseLog } from "../../middlewares/no-response-log";
import { requireOrgRole } from "../../middlewares/auth/require-org-role";
import { validate } from "../../middlewares/validation.middleware";
import { sendSevenContext } from "../conversation-integration/conversation-integration.middleware";
import { balancesController as c } from "./balances.controller";
import {
  bookingParamsValidator,
  bulkRemindersValidator,
  editPaymentValidator,
  listValidator,
  moveDueDateValidator,
  paymentParamsValidator,
  recordPaymentValidator,
  sendReminderValidator,
  summaryValidator,
} from "./balances.validator";

const router = Router();

// Read-only payments of one booking for any staff member who can read the booking (the service checks that access).
// Declared before the manager guard below.
router.get("/bookings/:bookingId/payments", validate(bookingParamsValidator), c.bookingPayments);

// Everything else is for admins and shop managers; the service re-checks scope on every call (fail closed).
router.use(requireOrgRole(["platform_admin", "org_admin", "branch_manager"]));

router.get("/summary", validate(summaryValidator), c.summary);
router.get("/", validate(listValidator), c.list);
// "Check unpaid in iSell": the preview counts and the queue press. Declared before /:bookingId. The replies carry no booking data,
// but are kept out of the request log like the booking iSell routes.
router.get("/isell-check-all", noResponseLog, c.isellCheckAllPreview);
router.post("/isell-check-all", noResponseLog, c.isellCheckAll);
// Declared before /:bookingId so "reminders" is never read as an id.
router.post("/reminders/bulk", validate(bulkRemindersValidator), sendSevenContext, c.bulkReminders);
router.get("/:bookingId", validate(bookingParamsValidator), c.detail);
router.post("/:bookingId/payments", validate(recordPaymentValidator), c.recordPayment);
router.patch("/:bookingId/payments/:paymentId", validate(editPaymentValidator), c.editPayment);
router.delete("/:bookingId/payments/:paymentId", validate(paymentParamsValidator), c.deletePayment);
router.put("/:bookingId/due-date", validate(moveDueDateValidator), sendSevenContext, c.moveDueDate);
router.post("/:bookingId/reminders", validate(sendReminderValidator), sendSevenContext, c.sendReminder);
router.delete("/:bookingId/legacy-paid", validate(bookingParamsValidator), c.undoLegacyPaid);

export default router;
