import { dealTypeHref } from "@/lib/deal-links";

export type LegacyDealKind = "quote" | "booking" | "enquiry";

/**
 * Where an old standalone quote / booking / enquiry URL now lives: the deal on its
 * client's page (`/clients/<id>?holiday=<kind>:<id>`). Query params from the old URL are
 * kept (except `holiday`, which the new URL owns). Returns null when no client is known.
 */
export function legacyDealRedirectUrl(
  kind: LegacyDealKind,
  dealId: string,
  clientId: string | null | undefined,
  search = "",
): string | null {
  if (!clientId || !dealId) return null;
  const base = dealTypeHref(kind, dealId, clientId);
  const extra = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  extra.delete("holiday");
  const rest = extra.toString();
  return rest ? `${base}&${rest}` : base;
}
