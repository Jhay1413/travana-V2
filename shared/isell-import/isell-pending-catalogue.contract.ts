// "Add missing hotels on save": when the iSell hotel is not in Travana's catalogue, Fill from iSell proposes a new resort and hotel
// (with a country and destination chosen from the EXISTING lists). Nothing is written until the booking is saved: until then the
// form holds a "new:<token>" id for the resort and hotel, and the preview carries the proposals here. Shared by server and client.

export const PENDING_ID_PREFIX = "new:";

export const PENDING_CATALOGUE_LIMITS = { maxEntries: 10, nameMax: 200, tokenMax: 16 } as const;

export const PENDING_LABEL_SUFFIX = "New — added when you save";

/**
 * One proposed catalogue row. A hotel sits under an existing resort (resortId) or under a proposed one (resortToken); a resort sits
 * under an EXISTING destination and its country (never created); a room type is a plain name in the shared room type list.
 */
export type PendingCatalogueEntry = PendingPlaceEntry | PendingRoomTypeEntry;

export interface PendingPlaceEntry {
  token: string;
  kind: "resort" | "hotel";
  /** The name as iSell shows it (a hotel: the full Accommodation Name). */
  name: string;
  destinationId: string;
  countryId: string;
  resortId?: string | null;
  resortToken?: string | null;
}

export interface PendingRoomTypeEntry {
  token: string;
  kind: "roomType";
  name: string;
}

export const pendingId = (token: string): string => `${PENDING_ID_PREFIX}${token}`;

export const isPendingCatalogueId = (id: unknown): id is string => typeof id === "string" && id.startsWith(PENDING_ID_PREFIX);

export const pendingToken = (id: string): string => id.slice(PENDING_ID_PREFIX.length);

/** "Hotel Test Sol · New — added when you save". */
export const pendingOptionLabel = (name: string): string => `${name} · ${PENDING_LABEL_SUFFIX}`;

/** The entries the form's current values still point at (a real pick drops the proposal), with the resorts their hotels need. */
export function referencedPendingEntries(entries: readonly PendingCatalogueEntry[], usedIds: ReadonlyArray<string | null | undefined>): PendingCatalogueEntry[] {
  const tokens = new Set(usedIds.filter(isPendingCatalogueId).map(pendingToken));
  const byToken = new Map(entries.map((e) => [e.token, e]));
  const out = new Map<string, PendingCatalogueEntry>();
  for (const token of tokens) {
    const entry = byToken.get(token);
    if (!entry) continue;
    out.set(entry.token, entry);
    if (entry.kind === "hotel" && entry.resortToken) {
      const resort = byToken.get(entry.resortToken);
      if (resort) out.set(resort.token, resort);
    }
  }
  return [...out.values()];
}
