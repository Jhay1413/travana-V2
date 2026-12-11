import { z } from "zod";
import {
  TRIP_CREATED_WINDOWS,
  TRIP_EXPORT_COLUMNS,
  TRIP_GROUP_KEYS,
  TRIP_GUEST_BANDS,
  TRIP_KINDS,
  TRIP_LIMITS,
  TRIP_SORT_KEYS,
  TRIP_SOURCES,
  TRIP_STATUSES,
  TRIP_TRAVEL_WINDOWS,
  type TripExportColumn,
  type TripFilters,
  type TripStatusKey,
} from "@shared/trip-explorer/trip-explorer.contract";
import type { ParsedExportQuery, ParsedItemsQuery, ParsedSummaryQuery } from "./trip-explorer.types";

/** Every "<kind>:<stored value>" the contract allows. */
const VALID_STATUS_KEYS: ReadonlySet<string> = new Set(
  TRIP_KINDS.flatMap((kind) => TRIP_STATUSES[kind].map((s) => `${kind}:${s}`)),
);

/** "<kind>:<uuid>", the TripRow.id shape. */
const ROW_ID = /^(enquiry|quote|booking):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------------------------------------------------
// The filters. ONE schema, used for the query string (after normaliseQuery) and for a saved view's JSON body.
// ---------------------------------------------------------------------------------------------------------------------

const wholePounds = z
  .number({ invalid_type_error: "Prices must be whole pounds" })
  .int("Prices must be whole pounds")
  .min(0, "Prices cannot be negative")
  .max(100_000_000, "That price is too large")
  .nullable()
  .default(null);

const filterShape = {
  kind: z.enum(["all", ...TRIP_KINDS], { errorMap: () => ({ message: "Unknown kind" }) }).default("all"),
  statuses: z
    .array(z.custom<TripStatusKey>((v) => typeof v === "string" && VALID_STATUS_KEYS.has(v), "Unknown status"))
    .max(VALID_STATUS_KEYS.size, "Too many statuses")
    .default([]),
  agentIds: z.array(z.string().trim().min(1, "Unknown agent").max(128, "Unknown agent")).max(100, "Too many agents").default([]),
  travel: z.enum(TRIP_TRAVEL_WINDOWS, { errorMap: () => ({ message: "Unknown travel window" }) }).default("any"),
  created: z.enum(TRIP_CREATED_WINDOWS, { errorMap: () => ({ message: "Unknown created window" }) }).default("any"),
  guests: z.enum(TRIP_GUEST_BANDS, { errorMap: () => ({ message: "Unknown guests band" }) }).default("any"),
  destinations: z.array(z.string().trim().min(1, "Unknown destination").max(160, "Unknown destination")).max(50, "Too many destinations").default([]),
  sources: z.array(z.enum(TRIP_SOURCES, { errorMap: () => ({ message: "Unknown source" }) })).max(TRIP_SOURCES.length, "Too many sources").default([]),
  priceMin: wholePounds,
  priceMax: wholePounds,
  q: z.string().trim().max(TRIP_LIMITS.searchMax, `Search is limited to ${TRIP_LIMITS.searchMax} characters`).default(""),
};

function checkPriceRange(value: { priceMin: number | null; priceMax: number | null }, ctx: z.RefinementCtx): void {
  if (value.priceMin !== null && value.priceMax !== null && value.priceMin > value.priceMax) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "The lowest price is above the highest price" });
  }
}

/** A complete TripFilters. Missing fields take their empty value; unknown fields are refused (saved-view hygiene). */
export const tripFiltersSchema = z.object(filterShape).strict().superRefine(checkPriceRange);

// ---------------------------------------------------------------------------------------------------------------------
// Query string -> typed values.
// ---------------------------------------------------------------------------------------------------------------------

type RawQuery = Record<string, unknown>;

const isRecord = (v: unknown): v is RawQuery => typeof v === "object" && v !== null && !Array.isArray(v);
const blankToUndefined = (v: unknown): unknown => (v === "" ? undefined : v);

/** "a,b,c" (or a repeated param) -> ["a","b","c"]. Anything that is not text is passed on for Zod to refuse. */
function commaList(v: unknown): unknown {
  if (v === undefined || v === "") return [];
  if (typeof v === "string") return v.split(",").map((s) => s.trim()).filter(Boolean);
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) {
    return (v as string[]).flatMap((s) => s.split(",")).map((s) => s.trim()).filter(Boolean);
  }
  return v;
}

/** Repeatable param whose values may contain commas (destination names). */
function repeatable(v: unknown): unknown {
  if (v === undefined || v === "") return [];
  if (typeof v === "string") return [v];
  return v;
}

function whole(v: unknown): unknown {
  if (v === undefined || v === "") return null;
  if (typeof v === "string") return /^-?\d+$/.test(v.trim()) ? Number(v) : Number.NaN;
  return v;
}

function optionalWhole(v: unknown): unknown {
  return v === undefined || v === "" ? undefined : whole(v);
}

/** Turns the raw Express query into the shapes the schemas expect. validate() does not write parsed values back. */
export function normaliseQuery(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  return {
    kind: blankToUndefined(raw.kind),
    statuses: commaList(raw.statuses),
    agentIds: commaList(raw.agentIds),
    travel: blankToUndefined(raw.travel),
    created: blankToUndefined(raw.created),
    guests: blankToUndefined(raw.guests),
    destinations: repeatable(raw.destinations),
    sources: commaList(raw.sources),
    priceMin: whole(raw.priceMin),
    priceMax: whole(raw.priceMax),
    q: blankToUndefined(raw.q),
    sort: blankToUndefined(raw.sort),
    dir: blankToUndefined(raw.dir),
    groupBy: blankToUndefined(raw.groupBy),
    page: optionalWhole(raw.page),
    pageSize: optionalWhole(raw.pageSize),
    columns: commaList(raw.columns),
    ids: commaList(raw.ids),
  };
}

const sortKey = z.enum(TRIP_SORT_KEYS, { errorMap: () => ({ message: "Unknown sort" }) });
const direction = z.enum(["asc", "desc"], { errorMap: () => ({ message: "dir must be asc or desc" }) });
const groupKey = z.enum(TRIP_GROUP_KEYS, { errorMap: () => ({ message: "Unknown groupBy" }) }).default("none");

const queryShape = {
  ...filterShape,
  sort: sortKey.optional(),
  dir: direction.optional(),
  groupBy: groupKey,
  page: z.number({ invalid_type_error: "page must be a number" }).int("page must be a whole number").min(1, "page must be 1 or more").max(100_000, "page is too large").default(1),
  pageSize: z
    .number({ invalid_type_error: "pageSize must be a number" })
    .int("pageSize must be a whole number")
    .min(1, "pageSize must be at least 1")
    .max(TRIP_LIMITS.maxPageSize, `pageSize is limited to ${TRIP_LIMITS.maxPageSize}`)
    .default(TRIP_LIMITS.pageSize),
  columns: z.array(z.enum(TRIP_EXPORT_COLUMNS, { errorMap: () => ({ message: "Unknown export column" }) })).max(TRIP_EXPORT_COLUMNS.length * 4, "Too many columns").default([]),
  ids: z.array(z.string().regex(ROW_ID, "Unknown row id")).max(TRIP_LIMITS.exportMaxRows, "Too many rows selected").default([]),
};

const queryObject = z.object(queryShape).superRefine(checkPriceRange);

const queryEnvelope = z.object({ query: z.preprocess(normaliseQuery, queryObject) });

// ---------------------------------------------------------------------------------------------------------------------
// Validators for validate() (one per endpoint family).
// ---------------------------------------------------------------------------------------------------------------------

export const tripQueryValidator = queryEnvelope;

export const createViewValidator = z.object({
  body: z.object({
    name: z
      .string({ required_error: "A name is required", invalid_type_error: "The name must be text" })
      .trim()
      .min(1, "A name is required")
      .max(TRIP_LIMITS.savedViewNameMax, `The name is limited to ${TRIP_LIMITS.savedViewNameMax} characters`),
    filters: tripFiltersSchema,
  }),
});

/** POST /export: the same fields as the query string, but as JSON so a long selection fits. */
const exportBodySchema = z
  .object({
    filters: tripFiltersSchema.optional(),
    sort: sortKey.optional(),
    dir: direction.optional(),
    columns: queryShape.columns,
    ids: queryShape.ids,
  })
  .strict();

export const exportBodyValidator = z.object({ body: exportBodySchema });

export const viewIdValidator = z.object({
  params: z.object({ id: z.string().uuid("Unknown view") }),
});

export const reassignValidator = z.object({
  body: z.object({
    transactionIds: z
      .array(z.string().uuid("Unknown deal"))
      .min(1, "Pick at least one deal")
      .max(TRIP_LIMITS.bulkReassignMax, `You can move at most ${TRIP_LIMITS.bulkReassignMax} deals at once`),
    agentId: z.string().trim().min(1, "Pick an agent").max(128, "Unknown agent"),
  }),
});

// ---------------------------------------------------------------------------------------------------------------------
// Typed readers the controller uses (the middleware has already accepted the request, so these do not fail in practice).
// ---------------------------------------------------------------------------------------------------------------------

function parseQuery(rawQuery: unknown): z.infer<typeof queryObject> {
  return queryObject.parse(normaliseQuery(rawQuery));
}

function filtersOf(q: z.infer<typeof queryObject>): TripFilters {
  return {
    kind: q.kind, statuses: q.statuses, agentIds: q.agentIds, travel: q.travel, created: q.created, guests: q.guests,
    destinations: q.destinations, sources: q.sources, priceMin: q.priceMin, priceMax: q.priceMax, q: q.q,
  };
}

/** No sort given = newest first; a sort given without a direction = ascending. */
function sortOf(q: { sort?: ParsedItemsQuery["sort"]; dir?: ParsedItemsQuery["dir"] }): { sort: ParsedItemsQuery["sort"]; dir: ParsedItemsQuery["dir"] } {
  if (!q.sort) return { sort: "created", dir: q.dir ?? "desc" };
  return { sort: q.sort, dir: q.dir ?? "asc" };
}

export function parseFiltersQuery(rawQuery: unknown): TripFilters {
  return filtersOf(parseQuery(rawQuery));
}

export function parseItemsQuery(rawQuery: unknown): ParsedItemsQuery {
  const q = parseQuery(rawQuery);
  return { filters: filtersOf(q), ...sortOf(q), groupBy: q.groupBy, page: q.page, pageSize: q.pageSize };
}

export function parseSummaryQuery(rawQuery: unknown): ParsedSummaryQuery {
  const q = parseQuery(rawQuery);
  return { filters: filtersOf(q), groupBy: q.groupBy };
}

function exportOf(
  filters: TripFilters,
  order: { sort: ParsedItemsQuery["sort"]; dir: ParsedItemsQuery["dir"] },
  requested: readonly TripExportColumn[],
  ids: readonly string[],
): ParsedExportQuery {
  const wanted = new Set<TripExportColumn>(requested);
  // Canonical order, whatever order was asked for; nothing asked for = every column.
  const columns = wanted.size === 0 ? [...TRIP_EXPORT_COLUMNS] : TRIP_EXPORT_COLUMNS.filter((c) => wanted.has(c));
  return { filters, ...order, columns, ids: Array.from(new Set(ids)) };
}

export function parseExportQuery(rawQuery: unknown): ParsedExportQuery {
  const q = parseQuery(rawQuery);
  return exportOf(filtersOf(q), sortOf(q), q.columns, q.ids);
}

export function parseExportBody(rawBody: unknown): ParsedExportQuery {
  const b = exportBodySchema.parse(rawBody);
  return exportOf(b.filters ?? tripFiltersSchema.parse({}), sortOf(b), b.columns, b.ids);
}
