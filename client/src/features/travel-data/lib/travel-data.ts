import type {
  HotelFilterChip,
  PlaceForm,
  PlaceSelection,
  TravelChildren,
  TravelEntity,
  TravelHotelFilter,
  TravelHotelRow,
  TravelInUseError,
  TravelPlaceLevel,
  TravelSearchHit,
  TravelTab,
  TravelTypeKind,
  TravelUsageCounts,
  TravelUsageScope,
} from "../types";

export const PLACE_LEVELS: readonly TravelPlaceLevel[] = ["country", "destination", "resort", "hotel"];

export const LEVEL_NAMES: Record<TravelPlaceLevel, { one: string; many: string }> = {
  country: { one: "Country", many: "Countries" },
  destination: { one: "Destination", many: "Destinations" },
  resort: { one: "Resort", many: "Resorts" },
  hotel: { one: "Hotel", many: "Hotels" },
};

export const ENTITY_FOR_LEVEL: Record<TravelPlaceLevel, TravelEntity> = {
  country: "countries",
  destination: "destinations",
  resort: "resorts",
  hotel: "accommodations",
};

export const ENTITY_FOR_TYPE: Record<TravelTypeKind, TravelEntity> = {
  "board-basis": "board-basis",
  "room-types": "room-types",
  "package-types": "package-types",
};

/** "1 country", "2 countries". */
export function plural(count: number, level: TravelPlaceLevel): string {
  const names = LEVEL_NAMES[level];
  return `${count} ${(count === 1 ? names.one : names.many).toLowerCase()}`;
}

export const HOTEL_FILTER_CHIPS: readonly HotelFilterChip[] = [
  { key: "all", label: "All hotels" },
  { key: "missing", label: "Missing details" },
  { key: "hidden", label: "Hidden" },
  { key: "five", label: "5 star" },
  { key: "unused", label: "Never quoted" },
];

/** What a hotel is missing, in the order the design lists it. Empty = complete. */
export function missingDetails(hotel: Pick<TravelHotelRow, "starRating" | "boardBasisIds" | "roomTypeIds">): string[] {
  const gaps: string[] = [];
  if (!hotel.starRating) gaps.push("star rating");
  if (hotel.roomTypeIds.length === 0) gaps.push("room types");
  if (hotel.boardBasisIds.length === 0) gaps.push("board types");
  return gaps;
}

export function starsText(rating: number | null): string {
  return rating ? "★".repeat(rating) : "";
}

export function usageTotal(usage: TravelUsageCounts): number {
  return usage.quotes + usage.bookings + usage.enquiries;
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "3 quotes, 1 booking and 2 enquiries" (zero parts are dropped; all zero reads "no quotes, bookings or enquiries"). */
export function usageSentence(usage: TravelUsageCounts): string {
  const parts: string[] = [];
  if (usage.quotes) parts.push(count(usage.quotes, "quote", "quotes"));
  if (usage.bookings) parts.push(count(usage.bookings, "booking", "bookings"));
  if (usage.enquiries) parts.push(count(usage.enquiries, "enquiry", "enquiries"));
  if (parts.length === 0) return "no quotes, bookings or enquiries";
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function scopeSuffix(scope: TravelUsageScope): string {
  return scope === "agency" ? " in your agency" : "";
}

export interface PlaceUsageInput {
  level: TravelPlaceLevel;
  usage: TravelUsageCounts;
  scope: TravelUsageScope;
  /** Items directly under it, and the hotels anywhere under it. */
  childCount: number;
  hotelCount: number;
  gaps?: string[];
}

/** The editor's usage line. Hotels: "Used in ...". Places: "N resorts and N hotels, used in ...". */
export function placeUsageText(input: PlaceUsageInput): string {
  const used = `${usageSentence(input.usage)}${scopeSuffix(input.scope)}`;
  if (input.level === "hotel") {
    const missing = input.gaps && input.gaps.length > 0 ? ` Missing: ${input.gaps.join(", ")}.` : "";
    return `Used in ${used}.${missing}`;
  }
  const below = PLACE_LEVELS[PLACE_LEVELS.indexOf(input.level) + 1];
  return `${plural(input.childCount, below)} and ${plural(input.hotelCount, "hotel")}, used in ${used}.`;
}

/** A board / room / package type's usage line. */
export function typeUsageText(hotelCount: number, usage: TravelUsageCounts, scope: TravelUsageScope, kind: TravelTypeKind): string {
  const used = `${usageSentence(usage)}${scopeSuffix(scope)}`;
  if (kind === "package-types") return `Used in ${used}.`;
  return `On ${count(hotelCount, "hotel", "hotels")}, used in ${used}.`;
}

/** Where a count tile sends you. Hotels go to the filtered table only when something is missing. */
export function tileTarget(key: TileKey, missingHotels: number): { tab: TravelTab; hotelFilter?: TravelHotelFilter } {
  switch (key) {
    case "boards":
      return { tab: "boards" };
    case "rooms":
      return { tab: "rooms" };
    case "packages":
      return { tab: "packages" };
    case "hotels":
      return missingHotels > 0 ? { tab: "hotels", hotelFilter: "missing" } : { tab: "places" };
    default:
      return { tab: "places" };
  }
}

export type TileKey = "countries" | "destinations" | "resorts" | "hotels" | "boards" | "rooms" | "packages";

export const TILE_LABELS: Record<TileKey, string> = {
  countries: "Countries",
  destinations: "Destinations",
  resorts: "Resorts",
  hotels: "Hotels",
  boards: "Board types",
  rooms: "Room types",
  packages: "Package types",
};

export interface TileSub {
  text: string;
  /** True for the amber "missing details" line. */
  warn: boolean;
}

/** The small line under a tile's number. */
export function tileSub(key: TileKey, hidden: number, missingHotels: number): TileSub {
  if (key === "hotels" && missingHotels > 0) return { text: `${missingHotels} missing details`, warn: true };
  return { text: hidden > 0 ? `${hidden} hidden` : "All showing", warn: false };
}

export const TYPE_LIST_COPY: Record<TravelTypeKind, { title: string; one: string; extraHead: string; usedHead: string; sub: string }> = {
  "board-basis": {
    title: "Board types",
    one: "board type",
    extraHead: "What’s included",
    usedHead: "Hotels",
    sub: "Board types agents can pick on hotels and quotes. Type straight into a box to change it.",
  },
  "room-types": {
    title: "Room types",
    one: "room type",
    extraHead: "Sleeps",
    usedHead: "Hotels",
    sub: "Room types agents can pick on hotels and quotes. Type straight into a box to change it.",
  },
  "package-types": {
    title: "Package types",
    one: "package type",
    extraHead: "Description",
    usedHead: "Quotes",
    sub: "The kinds of trip agents can quote, such as package holiday, hotel only or cruise. Type straight into a box to change it.",
  },
};

/** The Places selection a search hit or a hotel row jumps to: itself and every parent above it. */
export function selectionFromHit(hit: Pick<TravelSearchHit, "level" | "id" | "countryId" | "destinationId" | "resortId">): PlaceSelection {
  const sel: PlaceSelection = { country: null, destination: null, resort: null, hotel: null };
  if (hit.level === "country") return { ...sel, country: hit.id };
  sel.country = hit.countryId;
  if (hit.level === "destination") return { ...sel, destination: hit.id };
  sel.destination = hit.destinationId;
  if (hit.level === "resort") return { ...sel, resort: hit.id };
  sel.resort = hit.resortId;
  sel.hotel = hit.id;
  return sel;
}

/** "Spain › Costa Blanca" for a search hit: the parents, never the item itself. */
export function hitPath(hit: Pick<TravelSearchHit, "level" | "countryName" | "destinationName" | "resortName">): string {
  const parents = hit.level === "country" ? [] : hit.level === "destination" ? [hit.countryName] : hit.level === "resort" ? [hit.countryName, hit.destinationName] : [hit.countryName, hit.destinationName, hit.resortName];
  return parents.filter((p): p is string => !!p).join(" › ");
}

export function isInUseError(error: unknown): error is Error & { status: number; code: string; data: TravelInUseError } {
  if (!(error instanceof Error)) return false;
  const e = error as Error & { status?: number; code?: string };
  return e.status === 409 && e.code === "IN_USE";
}

/** Why a delete was refused, from the 409 body. Ends with the hide-it-instead hint. */
export function inUseMessage(name: string, body: Pick<TravelInUseError, "children" | "usage" | "hotelsTicking">): string {
  const reasons: string[] = [];
  const c: TravelChildren = body.children ?? {};
  if (c.destinations) reasons.push(count(c.destinations, "destination", "destinations"));
  if (c.airports) reasons.push(count(c.airports, "airport", "airports"));
  if (c.resorts) reasons.push(count(c.resorts, "resort", "resorts"));
  if (c.hotels) reasons.push(count(c.hotels, "hotel", "hotels"));
  if (body.hotelsTicking) reasons.push(`${count(body.hotelsTicking, "hotel", "hotels")} offering it`);
  if (usageTotal(body.usage) > 0) reasons.push(usageSentence(body.usage));
  const why = reasons.length > 0 ? ` It has ${joinList(reasons)}.` : "";
  return `${name} can’t be deleted.${why} Hide it instead so agents can’t pick it.`;
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Whether the row is known to be in use before asking the server (places under it, or deals using it). */
export function knownInUse(childCount: number, usage: TravelUsageCounts, hotelsTicking = 0): boolean {
  return childCount > 0 || hotelsTicking > 0 || usageTotal(usage) > 0;
}

export function emptyPlaceForm(): PlaceForm {
  return {
    name: "",
    code: "",
    currency: "",
    passportRule: "",
    type: "",
    transferMinutes: "",
    stars: 0,
    boardBasisIds: [],
    roomTypeIds: [],
    airportIds: [],
    isActive: true,
  };
}

/** transfer_minutes as the API wants it: a whole number 0 to 1440, or null when blank. Returns undefined when invalid. */
export function parseTransferMinutes(text: string): number | null | undefined {
  const t = text.trim();
  if (t === "") return null;
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return n <= 1440 ? n : undefined;
}

export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

/** The name a user typed collides with a sibling (case-insensitive, ignoring the row being edited). */
export function duplicateName(name: string, siblings: ReadonlyArray<{ id: string; name: string }>, ignoreId?: string): string | null {
  const wanted = name.trim().toLowerCase();
  const hit = siblings.find((s) => s.id !== ignoreId && s.name.trim().toLowerCase() === wanted);
  return hit ? hit.name : null;
}

/** The message to show for a failed request: the server's text when it has one. */
export function requestErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
