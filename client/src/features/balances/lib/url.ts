const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The booking in ?booking=<id> (the drawer to open); anything that isn't an id means none. */
export function bookingFromSearch(search: string): string | null {
  const v = new URLSearchParams(search).get("booking");
  return v && ID.test(v) ? v : null;
}

/** The query string with ?booking set (or removed), keeping every other parameter such as ?branchId. */
export function searchWithBooking(search: string, bookingId: string | null): string {
  const params = new URLSearchParams(search);
  if (bookingId) params.set("booking", bookingId);
  else params.delete("booking");
  const text = params.toString();
  return text ? `?${text}` : "";
}

export { balanceDrawerHref } from "@/lib/balance-links";
