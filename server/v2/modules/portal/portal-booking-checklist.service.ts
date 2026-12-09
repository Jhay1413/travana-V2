import type { PortalBookingChecklist } from '@shared/portal-booking-checklist';
import { bookingChecklistService } from '../booking-checklist/booking-checklist.service';

export const portalBookingChecklistService = {
  /**
   * The signed-in customer's checklist for one of their own live bookings. Anyone else's booking, a missing id and a
   * booking that is not live all answer the same 404. No money amounts and no passport numbers are in the answer.
   */
  async get(clientId: string, bookingId: string): Promise<PortalBookingChecklist> {
    return bookingChecklistService.portalChecklist(clientId, bookingId);
  },
};
