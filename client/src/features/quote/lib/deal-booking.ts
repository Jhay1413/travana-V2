/** The booking a quote's deal already has (server: quote detail `deal_booking`). */
export interface DealBooking {
  id: string;
  hays_ref: string | null;
  supplier_ref: string | null;
  booking_status: string | null;
  is_active: boolean;
  /** True when it is THIS quote that was converted into that booking. */
  from_this_quote: boolean;
}

export const DEAL_ALREADY_BOOKED = "DEAL_ALREADY_BOOKED";
export const QUOTE_ALREADY_CONVERTED = "QUOTE_ALREADY_CONVERTED";

function refLabel(ref: string | null | undefined): string {
  return ref && ref.trim() ? ref.trim() : "no reference";
}

/** Banner text shown on a quote whose deal already has a booking; null when it has none. */
export function dealBookingBannerText(dealBooking: DealBooking | null | undefined): string | null {
  if (!dealBooking) return null;
  const ref = refLabel(dealBooking.hays_ref);
  if (dealBooking.from_this_quote) {
    return `This quote was converted into booking ${ref}. Changes here do not affect that booking.`;
  }
  return `This quote is part of a deal that already has a booking (${ref}). Changes here do not affect that booking. Converting it will create a separate deal.`;
}

type ErrorBody = { code?: unknown; existingBooking?: { id?: unknown; haysRef?: unknown; status?: unknown } };

/** The booking carried by a 409 QUOTE_ALREADY_CONVERTED answer (this quote was itself converted), or null for any other error. */
export function alreadyConvertedFromError(err: unknown): { id: string | null; haysRef: string | null } | null {
  if (typeof err !== "object" || err === null) return null;
  const e = err as { code?: unknown; data?: ErrorBody; response?: { data?: ErrorBody } };
  const body = e.data ?? e.response?.data;
  if ((e.code ?? body?.code) !== QUOTE_ALREADY_CONVERTED) return null;
  const existing = body?.existingBooking;
  return {
    id: typeof existing?.id === "string" ? existing.id : null,
    haysRef: typeof existing?.haysRef === "string" ? existing.haysRef : null,
  };
}

/** The existing booking carried by a 409 DEAL_ALREADY_BOOKED answer, or null for any other error. */
export function existingBookingFromError(err: unknown): { haysRef: string | null; status: string | null } | null {
  if (typeof err !== "object" || err === null) return null;
  const e = err as {
    code?: unknown;
    data?: { code?: unknown; existingBooking?: { haysRef?: unknown; status?: unknown } };
    response?: { data?: { code?: unknown; existingBooking?: { haysRef?: unknown; status?: unknown } } };
  };
  const body = e.data ?? e.response?.data;
  const code = e.code ?? body?.code;
  if (code !== DEAL_ALREADY_BOOKED) return null;
  const existing = body?.existingBooking;
  return {
    haysRef: typeof existing?.haysRef === "string" ? existing.haysRef : null,
    status: typeof existing?.status === "string" ? existing.status : null,
  };
}
