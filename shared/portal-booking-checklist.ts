// Contract for the Customer Hub (portal) per-booking checklist. Shared by server and client.
import type { ChecklistStepKey, PickUpMethod } from "./booking-checklist";

export interface PortalChecklistStep {
  key: ChecklistStepKey;
  done: boolean;
  /** passportInfo only. */
  passengersReady?: number;
  passengersTotal?: number;
  /** ticketsInHouse and checkIn: files in that section the client can see. */
  visibleFiles?: number;
  /** ticketsPickUp only. */
  pickUpMethod?: PickUpMethod | null;
}

export interface PortalBookingChecklist {
  bookingId: string;
  steps: PortalChecklistStep[];
  /** Passengers travelling on this booking ("lead" when the lead has no row yet). */
  passengerIds: string[];
}
