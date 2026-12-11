import {
  EMPTY_TRIP_FILTERS,
  type TripFilters,
  type TripGroupKey,
  type TripKind,
  type TripRow,
  type TripSortKey,
} from "@shared/trip-explorer/trip-explorer.contract";
import { firstSortDir } from "../lib/trip-columns";
import type { TripSortDir } from "../lib/trip-query";

export const TRIP_LAYOUTS = ["table", "cards", "board", "calendar", "summary"] as const;
export type TripLayout = (typeof TRIP_LAYOUTS)[number];

export const LAYOUT_LABELS: Record<TripLayout, string> = {
  table: "Table",
  cards: "Cards",
  board: "Board",
  calendar: "Calendar",
  summary: "Summary",
};

export interface StatusMessage {
  text: string;
  tone: "success" | "error";
}

export interface TripState {
  filters: TripFilters;
  sort: TripSortKey;
  dir: TripSortDir;
  groupBy: TripGroupKey;
  layout: TripLayout;
  /** 1-based. */
  page: number;
  /** TripRow.id -> its transaction id, so a selection survives paging and can be reassigned. */
  selected: Record<string, string>;
  /** The row the detail panel was opened on (a snapshot; the live copy is read from the lists when it is still there). */
  detail: TripRow | null;
  message: StatusMessage | null;
  /** Bumped whenever the filters are replaced wholesale (a view, Clear all), so the search box restarts from `filters.q`. */
  filtersEpoch: number;
}

export type TripAction =
  | { type: "patchFilters"; patch: Partial<TripFilters> }
  | { type: "replaceFilters"; filters: TripFilters }
  | { type: "setKind"; kind: TripKind | "all" }
  | { type: "clearAll" }
  | { type: "sortBy"; key: TripSortKey }
  | { type: "setGroupBy"; groupBy: TripGroupKey }
  | { type: "setLayout"; layout: TripLayout }
  | { type: "restoreLayout"; layout: TripLayout }
  | { type: "setPage"; page: number }
  | { type: "toggleSelect"; row: TripRow }
  | { type: "selectMany"; rows: readonly TripRow[]; on: boolean }
  | { type: "clearSelection" }
  | { type: "openDetail"; row: TripRow }
  | { type: "closeDetail" }
  | { type: "setMessage"; message: StatusMessage | null };

export function initialTripState(layout: TripLayout): TripState {
  return {
    filters: EMPTY_TRIP_FILTERS,
    sort: "created",
    dir: "desc",
    groupBy: "none",
    layout,
    page: 1,
    selected: {},
    detail: null,
    message: null,
    filtersEpoch: 0,
  };
}

/** Any change to what is being looked at goes back to page 1 and drops the old status message. */
function refined(state: TripState, filters: TripFilters): TripState {
  return { ...state, filters, page: 1, message: null };
}

/** The same, for filters that replace the old ones as a whole: the search box must follow them. */
function replaced(state: TripState, filters: TripFilters): TripState {
  return { ...refined(state, filters), filtersEpoch: state.filtersEpoch + 1 };
}

export function tripReducer(state: TripState, action: TripAction): TripState {
  switch (action.type) {
    case "patchFilters":
      return refined(state, { ...state.filters, ...action.patch });
    case "replaceFilters":
      return replaced(state, action.filters);
    case "setKind":
      return refined(state, { ...state.filters, kind: action.kind, statuses: [] });
    case "clearAll":
      return replaced(state, { ...EMPTY_TRIP_FILTERS, kind: state.filters.kind });
    case "sortBy": {
      const same = state.sort === action.key;
      return { ...state, sort: action.key, dir: same ? (state.dir === "asc" ? "desc" : "asc") : firstSortDir(action.key), page: 1 };
    }
    case "setGroupBy":
      return { ...state, groupBy: action.groupBy, page: 1 };
    case "setLayout":
      return { ...state, layout: action.layout, page: 1 };
    case "restoreLayout":
      return state.layout === action.layout ? state : { ...state, layout: action.layout, page: 1 };
    case "setPage":
      return { ...state, page: Math.max(1, action.page) };
    case "toggleSelect": {
      const selected = { ...state.selected };
      if (selected[action.row.id]) delete selected[action.row.id];
      else selected[action.row.id] = action.row.transactionId;
      return { ...state, selected };
    }
    case "selectMany": {
      const selected = { ...state.selected };
      for (const row of action.rows) {
        if (action.on) selected[row.id] = row.transactionId;
        else delete selected[row.id];
      }
      return { ...state, selected };
    }
    case "clearSelection":
      return { ...state, selected: {} };
    case "openDetail":
      return { ...state, detail: action.row };
    case "closeDetail":
      return { ...state, detail: null };
    case "setMessage":
      return { ...state, message: action.message };
    default:
      return state;
  }
}

export function selectedIds(state: Pick<TripState, "selected">): string[] {
  return Object.keys(state.selected);
}

/** The distinct deals behind the selection (a deal with two bookings is one deal to reassign). */
export function selectedTransactionIds(state: Pick<TripState, "selected">): string[] {
  return Array.from(new Set(Object.values(state.selected)));
}
