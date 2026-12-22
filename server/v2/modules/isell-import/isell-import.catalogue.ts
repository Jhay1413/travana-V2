import { pendingId, PENDING_CATALOGUE_LIMITS, type PendingCatalogueEntry } from "@shared/isell-import/isell-pending-catalogue.contract";
import type { HotelPlace, LocationAiContext, LocationChooser, NamedOption } from "./isell-import.catalogue-ai";

// Where a hotel that is not in the catalogue would go, decided BEFORE the booking is saved and written NOWHERE: the answer is a
// proposal (a new resort and a new hotel, under an EXISTING destination and country) that the booking save carries out inside its own
// transaction. Deterministic first: a resort with exactly that name already knows its destination and country. Only when it does
// not (none, or several with that name) is the AI asked, and it can only choose from the existing country and destination lists.

export interface CatalogueReads {
  resortsByName(name: string): Promise<Array<{ id: string; destinationId: string | null; countryId: string | null }>>;
  countries(): Promise<NamedOption[]>;
  destinations(countryId: string): Promise<NamedOption[]>;
  resortIdUnderDestination(destinationId: string, name: string): Promise<string | null>;
  hotelIdUnderResort(resortId: string, name: string): Promise<string | null>;
  /** The one room type of this name in the shared list (case and spacing ignored), or null. */
  roomTypeIdByName(name: string): Promise<string | null>;
}

export interface HotelRequest {
  /** What the caller calls this hotel (the primary hotel, or a stay row's index). */
  key: string;
  hotelName: string;
  resort: string | null;
  address: string | null;
}

export type HotelProposal =
  /** The hotel already exists under that resort (the plain name lookup missed it): just use it. */
  | { kind: "existing"; hotelId: string; resortId: string; destinationId: string; countryId: string; byAi: boolean }
  /** A new hotel (and maybe a new resort) to add on save. */
  | { kind: "pending"; hotelToken: string; resortId: string | null; resortToken: string | null; destinationId: string; countryId: string; byAi: boolean };

export interface ProposalSet {
  byKey: Record<string, HotelProposal>;
  /** Room types by their key (see roomTypeKey): an existing id, or a pending token. */
  roomTypes: Record<string, { id: string } | { token: string }>;
  pending: PendingCatalogueEntry[];
}

/** The key a room type name is looked up under: case and spacing ignored. */
export const roomTypeKey = (name: string): string => name.replace(/\s+/g, " ").trim().toLowerCase();

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Proposals for the hotels the catalogue does not have. A hotel it cannot place is simply absent from `byKey` (the staff pick). */
export async function proposeHotels(requests: HotelRequest[], reads: CatalogueReads, ai: LocationChooser, ctx: LocationAiContext): Promise<ProposalSet> {
  const byKey: Record<string, HotelProposal> = {};
  const pending: PendingCatalogueEntry[] = [];
  const newResorts = new Map<string, string>();
  let resortCount = 0;
  let hotelCount = 0;
  const countriesCache: { list?: NamedOption[] } = {};

  for (const req of requests) {
    if (pending.length + 2 > PENDING_CATALOGUE_LIMITS.maxEntries) break;
    const resortText = squash(req.resort ?? "");
    const hotelName = squash(req.hotelName).slice(0, PENDING_CATALOGUE_LIMITS.nameMax);
    if (resortText === "" || hotelName === "") continue;

    // 1. A resort with exactly this name tells us its destination and country (no AI).
    let resortId: string | null = null;
    let destinationId: string | null = null;
    let countryId: string | null = null;
    let byAi = false;
    const known = (await reads.resortsByName(resortText)).filter((r) => r.destinationId && r.countryId);
    if (known.length === 1) {
      resortId = known[0].id;
      destinationId = known[0].destinationId;
      countryId = known[0].countryId;
    } else {
      // 2. The AI chooses a country, then a destination of it, from the existing lists only.
      const place: HotelPlace = { resort: resortText, hotelName, address: req.address };
      const countries = (countriesCache.list ??= await reads.countries());
      const pickedCountry = await ai.chooseCountry(place, countries, ctx);
      if (!pickedCountry || !countries.some((c) => c.id === pickedCountry)) continue;
      const destinations = await reads.destinations(pickedCountry);
      const pickedDestination = await ai.chooseDestination(place, destinations, ctx);
      if (!pickedDestination || !destinations.some((d) => d.id === pickedDestination)) continue;
      destinationId = pickedDestination;
      countryId = pickedCountry;
      byAi = true;
      resortId = await reads.resortIdUnderDestination(destinationId, resortText);
    }
    if (!destinationId || !countryId) continue;

    // 3. The hotel: an existing one under an existing resort is used; otherwise a new one is proposed.
    if (resortId) {
      const hotelId = await reads.hotelIdUnderResort(resortId, hotelName);
      if (hotelId) {
        byKey[req.key] = { kind: "existing", hotelId, resortId, destinationId, countryId, byAi };
        continue;
      }
    }
    let resortToken: string | null = null;
    if (!resortId) {
      const mapKey = `${destinationId}|${resortText.toLowerCase()}`;
      resortToken = newResorts.get(mapKey) ?? null;
      if (!resortToken) {
        resortCount += 1;
        resortToken = `r${resortCount}`;
        newResorts.set(mapKey, resortToken);
        pending.push({ token: resortToken, kind: "resort", name: resortText.slice(0, PENDING_CATALOGUE_LIMITS.nameMax), destinationId, countryId });
      }
    }
    hotelCount += 1;
    const hotelToken = `h${hotelCount}`;
    pending.push({ token: hotelToken, kind: "hotel", name: hotelName, destinationId, countryId, resortId, resortToken });
    byKey[req.key] = { kind: "pending", hotelToken, resortId, resortToken, destinationId, countryId, byAi };
  }
  return { byKey, roomTypes: {}, pending };
}

/**
 * Hotels, resorts AND room types in one go. A room type iSell names is matched against the room type list (case and spacing
 * ignored); one that is not there is proposed as a new entry, added when the booking is saved. No AI is involved for room types.
 */
export async function proposeCatalogue(requests: HotelRequest[], roomTypeNames: string[], reads: CatalogueReads, ai: LocationChooser, ctx: LocationAiContext): Promise<ProposalSet> {
  const set = await proposeHotels(requests, reads, ai, ctx);
  let count = 0;
  for (const raw of roomTypeNames) {
    const name = squash(raw).slice(0, PENDING_CATALOGUE_LIMITS.nameMax);
    const key = roomTypeKey(name);
    if (key === "" || set.roomTypes[key]) continue;
    const id = await reads.roomTypeIdByName(name);
    if (id) {
      set.roomTypes[key] = { id };
      continue;
    }
    if (set.pending.length >= PENDING_CATALOGUE_LIMITS.maxEntries) continue;
    count += 1;
    const token = `t${count}`;
    set.pending.push({ token, kind: "roomType", name });
    set.roomTypes[key] = { token };
  }
  return set;
}

/** The form's id for a proposal's resort: the real one, or the pending one. */
export const resortFieldFor = (p: HotelProposal): string => (p.kind === "existing" ? p.resortId : p.resortId ?? pendingId(p.resortToken ?? ""));
