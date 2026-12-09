import { useQuery } from "@tanstack/react-query";
import type { PortalBookingChecklist } from "@shared/portal-booking-checklist";
import { getPortalToken, portalFetch, PortalApiError } from "@/hooks/use-portal-api";
import { PORTAL_ENDPOINTS } from "./portal-endpoints";

/** Under the "portal" namespace, so signing out clears these too. */
export const portalBookingChecklistKeys = {
  all: ["portal", "booking-checklist"] as const,
  detail: (bookingId: string) => ["portal", "booking-checklist", bookingId] as const,
};

/** The checklist rows for one of the customer's bookings. A 404 (not theirs, or gone) is not retried. */
export function usePortalBookingChecklist(bookingId: string) {
  return useQuery<PortalBookingChecklist, PortalApiError>({
    queryKey: portalBookingChecklistKeys.detail(bookingId),
    queryFn: () => portalFetch(PORTAL_ENDPOINTS.bookingChecklist(bookingId)),
    retry: false,
    enabled: !!bookingId && !!getPortalToken(),
  });
}
