/**
 * Builds the href for a deal (quote/booking/enquiry) or client task/row.
 *
 * Client-linked deals open in the client dashboard's new detail view (via the
 * `?holiday=` deep link, parsed in client/src/pages/client/index.tsx). Client-less
 * deals have no client page: see `clientlessDealPath`.
 *
 * Note: pipeline-live-panel.tsx's `dealHref` implements the same mapping for
 * `Transaction` objects (which carry the primary quote directly rather than
 * an entityType/entityId pair) — keep the two in sync if this logic changes.
 */
export type DealPathKind = "quote" | "booking" | "enquiry";

/**
 * Where a deal with NO client opens. A quote opens in the social quote view (the only quote page without a
 * client). Enquiries and bookings keep `/enquiries/:id` and `/bookings/:id`, which the deal-redirect page
 * resolves: a record that turns out to have a client is sent to its client page, otherwise the standalone page shows.
 */
export function clientlessDealPath(entityType: DealPathKind, entityId: string): string {
  if (entityType === "quote") return `/social-posts/quotes/${entityId}`;
  return entityType === "enquiry" ? `/enquiries/${entityId}` : `/bookings/${entityId}`;
}

export function dealDeepLinkHref(
  entityType: string | null | undefined,
  entityId: string | null | undefined,
  clientId: string | null | undefined,
): string | null {
  if ((entityType === "quote" || entityType === "booking" || entityType === "enquiry") && entityId) {
    if (clientId) return `/clients/${clientId}?holiday=${entityType}:${encodeURIComponent(entityId)}`;
    return clientlessDealPath(entityType, entityId);
  }
  if (entityType === "client" && clientId) return `/clients/${clientId}`;
  return null;
}

/**
 * Builds the href for a deal of a known type (quote/booking/enquiry) — a thin
 * wrapper around `dealDeepLinkHref` for call sites that already know their
 * entity type statically and don't need the `null`-returning task/client
 * handling above.
 */
export function dealTypeHref(
  entityType: "quote" | "booking" | "enquiry",
  entityId: string,
  clientId: string | null | undefined,
): string {
  return dealDeepLinkHref(entityType, entityId, clientId) as string;
}
