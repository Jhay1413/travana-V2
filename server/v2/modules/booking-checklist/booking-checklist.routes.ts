import { Router } from "express";
import { blockReadOnlyClientRoles } from "../../middlewares/auth/block-read-only-roles";
import { validate } from "../../middlewares/validation.middleware";
import { bookingChecklistController } from "./booking-checklist.controller";
import { clientChecklistsValidator, setPassengersValidator, stepActionValidator } from "./booking-checklist.validator";

/** Mounted at /neon-clients/:clientId/booking-checklists (before /neon-clients, like the passengers router). */
export const clientBookingChecklistRoutes = Router({ mergeParams: true });
clientBookingChecklistRoutes.get("/", validate(clientChecklistsValidator), bookingChecklistController.listForClient);

/** Mounted at /booking-checklists. Writes: social_media_manager is refused here and again in the service. */
export const bookingChecklistRoutes = Router();
bookingChecklistRoutes.put("/:bookingId/passengers", blockReadOnlyClientRoles, validate(setPassengersValidator), bookingChecklistController.setPassengers);
bookingChecklistRoutes.patch("/:bookingId/steps", blockReadOnlyClientRoles, validate(stepActionValidator), bookingChecklistController.applyStep);
