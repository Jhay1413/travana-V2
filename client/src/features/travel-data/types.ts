import type { TravelHotelFilter, TravelPlaceLevel } from "@shared/travel-data/travel-data.contract";

export type {
  TravelChildren,
  TravelCountryRow,
  TravelDestinationNode,
  TravelHotelFilter,
  TravelHotelRow,
  TravelImportAction,
  TravelImportRequest,
  TravelImportResult,
  TravelImportRowResult,
  TravelInUseError,
  TravelOverview,
  TravelPage,
  TravelPlaceLevel,
  TravelPlacesResponse,
  TravelResortRow,
  TravelSearchHit,
  TravelTypeKind,
  TravelTypeRow,
  TravelUsageCounts,
  TravelUsageDetail,
  TravelUsageScope,
  TravelAirportRef,
} from "@shared/travel-data/travel-data.contract";

/** The page's tabs, in order. */
export type TravelTab = "places" | "hotels" | "boards" | "rooms" | "packages";

/** The settings modules that take the page's edits. */
export type TravelEntity = "countries" | "destinations" | "resorts" | "accommodations" | "board-basis" | "room-types" | "package-types";

/** What the Places editor is working on: an existing row, or a new one under a parent. */
export interface PlaceSelection {
  country: string | null;
  destination: string | null;
  resort: string | null;
  hotel: string | null;
}

/** The editor form state, one shape for every level. Numbers are kept as text until saved. */
export interface PlaceForm {
  name: string;
  code: string;
  currency: string;
  passportRule: string;
  type: string;
  transferMinutes: string;
  stars: number;
  boardBasisIds: string[];
  roomTypeIds: string[];
  airportIds: string[];
  isActive: boolean;
}

export interface HotelFilterChip {
  key: TravelHotelFilter;
  label: string;
}

/** Everything the Places editor needs about the thing being edited (or the new thing being added). */
export interface EditorModel {
  level: TravelPlaceLevel;
  /** null while adding. */
  id: string | null;
  /** The country / destination / resort the row sits under (null for a country). */
  parentId: string | null;
  initial: PlaceForm;
  /** "Spain › Costa Blanca" or "All countries". */
  crumb: string;
  /** The usage line; empty while adding. */
  usageText: string;
  /** Known to be in use before asking the server (places or deals under it). */
  inUse: boolean;
  siblings: Array<{ id: string; name: string }>;
  /** Changes whenever the saved data does, so the form restarts from it. */
  resetKey: string;
}
