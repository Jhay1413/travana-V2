import { sql, type SQL } from "drizzle-orm";
import { accomodation_list, destination, lodges, package_type, park, quote, quote_accomodation, quote_cruise, resorts } from "@shared/schema";
import { COMMUNITY_REGION_KEYS, communityRegionFor, type CommunityRegion } from "@shared/community/community-region";

// Pure SQL fragments of the Social posts board's holiday type and destination filters (no database access). Every fragment is
// a scalar subquery or an EXISTS on the outer quote row, so none multiplies rows. Each is parenthesised: drizzle's and() does
// not wrap raw fragments.

/** Country ids per region, worked out from the country table with the shared name lists. */
export type CountryIdsByRegion = ReadonlyMap<CommunityRegion, readonly string[]>;

export function groupCountryIdsByRegion(countries: readonly { id: string; name: string | null }[]): CountryIdsByRegion {
  const byRegion = new Map<CommunityRegion, string[]>();
  for (const c of countries) {
    const region = communityRegionFor(c.name);
    byRegion.set(region, [...(byRegion.get(region) ?? []), c.id]);
  }
  return byRegion;
}

/** The quote's primary accommodation, joined up to its destination (the same join the card uses). */
const primaryDestinationFrom = sql`FROM ${quote_accomodation}
  JOIN ${accomodation_list} ON ${quote_accomodation.accomodation_id} = ${accomodation_list.id}
  JOIN ${resorts} ON ${accomodation_list.resorts_id} = ${resorts.id}
  JOIN ${destination} ON ${resorts.destination_id} = ${destination.id}
  WHERE ${quote_accomodation.quote_id} = ${quote.id} AND ${quote_accomodation.is_primary} = true
  ORDER BY ${quote_accomodation.id}
  LIMIT 1`;

const primaryCountryId = sql`(SELECT ${destination.country_id} ${primaryDestinationFrom})`;

/** The destination the card shows: the primary accommodation's, else the lodge's park. '' when neither. */
export const boardDestinationExpr = sql<string>`COALESCE(
  NULLIF(trim((SELECT ${destination.name} ${primaryDestinationFrom})), ''),
  NULLIF(trim((SELECT ${park.name} FROM ${lodges} JOIN ${park} ON ${lodges.park_id} = ${park.id} WHERE ${lodges.id} = ${quote.lodge_id} LIMIT 1)), ''),
  '')`;

/** The destination as it is grouped and matched: case-insensitively. */
export const boardDestinationKeyExpr = sql<string>`LOWER(${boardDestinationExpr})`;

const packageTypeLike = (...words: string[]): SQL =>
  sql`EXISTS (SELECT 1 FROM ${package_type} WHERE ${package_type.id} = ${quote.holiday_type_id} AND (${sql.join(
    words.map((w) => sql`LOWER(${package_type.name}) LIKE ${`%${w}%`}`),
    sql` OR `,
  )}))`;

const cruiseCond = sql`(${packageTypeLike("cruise")} OR LOWER(${quote.quote_type}) LIKE ${"%cruise%"} OR EXISTS (SELECT 1 FROM ${quote_cruise} WHERE ${quote_cruise.quote_id} = ${quote.id}))`;

const lodgeCond = sql`(${packageTypeLike("hot tub", "lodge")} OR ${quote.quote_type} = ${"hot_tub_break"} OR LOWER(${quote.quote_type}) LIKE ${"%lodge%"} OR ${quote.lodge_id} IS NOT NULL)`;

const idList = (ids: readonly string[]): SQL => sql.join(ids.map((id) => sql`${id}`), sql`, `);

/** One holiday type tile. Cruises win over Lodges, which win over the country's region. */
export function boardTypeCond(type: CommunityRegion, countries: CountryIdsByRegion): SQL {
  if (type === "cruise") return cruiseCond;
  if (type === "lodge") return sql`(NOT ${cruiseCond} AND ${lodgeCond})`;
  const neither = sql`NOT ${cruiseCond} AND NOT ${lodgeCond}`;
  if (type === "other") {
    const mapped = COMMUNITY_REGION_KEYS.flatMap((key) => countries.get(key) ?? []);
    return mapped.length
      ? sql`(${neither} AND (${primaryCountryId} IS NULL OR ${primaryCountryId} NOT IN (${idList(mapped)})))`
      : sql`(${neither})`;
  }
  const ids = countries.get(type) ?? [];
  return ids.length ? sql`(${neither} AND ${primaryCountryId} IN (${idList(ids)}))` : sql`false`;
}

/** Any of the picked holiday types; undefined when none is picked. */
export function boardTypesCond(types: readonly CommunityRegion[], countries: CountryIdsByRegion): SQL | undefined {
  if (types.length === 0) return undefined;
  return sql`(${sql.join(types.map((t) => boardTypeCond(t, countries)), sql` OR `)})`;
}

/** Any of the picked destinations; undefined when none is picked. */
export function boardDestsCond(dests: readonly string[]): SQL | undefined {
  if (dests.length === 0) return undefined;
  return sql`(${boardDestinationKeyExpr} IN (${sql.join(dests.map((d) => sql`${d.trim().toLowerCase()}`), sql`, `)}))`;
}
