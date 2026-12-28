import { AppError } from "../../utils/error-handler";
import { lookupService } from "../../lookup/lookup.service";
import { airportSettingsService } from "../../settings/airport/airport.service";
import { tourOperatorService } from "../tour-operator/tour-operator.service";
import { communityPostRepository } from "./community-post.repository";
import { buildPostDetails, collectDetailIds, emptyDetailNames, type DetailIds, type DetailNames } from "./community-post.details";
import type { CommunityPostDetails } from "./community-post.details.types";

const NOT_AVAILABLE = "This community post is no longer available";

const byId = <T extends { id: string }, V>(list: readonly T[], value: (row: T) => V): Map<string, V> => new Map(list.map((row) => [row.id, value(row)]));

/** One airport by id; a missing or unreadable airport just has no name (the popup leaves it out). */
async function airportName(id: string): Promise<[string, { code: string; name: string }] | null> {
  try {
    const row = await airportSettingsService.findById(id);
    return [id, { code: row.airport_code ?? "", name: row.airport_name ?? "" }];
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 404) return null;
    throw err;
  }
}

/** Names for every id the form carries, through the lookup / settings / tour operator services (a hidden catalogue row still resolves). */
async function resolveNames(ids: DetailIds): Promise<DetailNames> {
  const names = emptyDetailNames();
  const [packageTypes, catalogue, board, rooms, airports, accommodations, resorts, destinations, parks, lodges] = await Promise.all([
    ids.packageTypes.length ? lookupService.getPackageTypes({ ids: ids.packageTypes }) : [],
    ids.operators.length ? tourOperatorService.listActiveCatalogue() : [],
    ids.boardBasis.length ? lookupService.getBoardBasis({ ids: ids.boardBasis }) : [],
    ids.roomTypes.length ? lookupService.getRoomTypes({ ids: ids.roomTypes }) : [],
    Promise.all(ids.airports.map(airportName)),
    ids.accommodations.length ? lookupService.getAccommodations({ ids: ids.accommodations }) : [],
    ids.resorts.length ? lookupService.getResorts({ ids: ids.resorts }) : [],
    ids.destinations.length ? lookupService.getDestinations({ ids: ids.destinations }) : [],
    ids.parks.length ? lookupService.getParks() : [],
    ids.lodges.length ? lookupService.getLodges() : [],
  ]);
  names.packageTypes = byId(packageTypes, (r) => r.name);
  names.operators = byId(
    catalogue.filter((r) => ids.operators.includes(r.id)),
    (r) => r.name,
  );
  names.boardBasis = byId(board, (r) => r.type);
  names.roomTypes = byId(rooms, (r) => r.name ?? "");
  names.airports = new Map(airports.filter((a): a is [string, { code: string; name: string }] => a !== null));
  names.accommodations = byId(accommodations, (r) => ({
    name: r.name,
    starRating: r.star_rating ?? null,
    resort: r.resort_name ?? null,
    destination: r.destination_name ?? null,
    countryId: r.country_id ?? null,
  }));
  names.resorts = byId(resorts, (r) => ({ name: r.name, destination: r.destination_name ?? null, countryId: r.country_id ?? null }));
  names.destinations = byId(destinations, (r) => ({ name: r.name, countryId: r.country_id ?? null }));
  names.parks = byId(
    parks.filter((r) => ids.parks.includes(r.id)),
    (r) => ({ name: r.name ?? "", location: r.location ?? r.city ?? null }),
  );
  names.lodges = byId(
    lodges.filter((r) => ids.lodges.includes(r.id)),
    (r) => ({ name: r.lodge_name ?? "", sleeps: r.sleeps ?? null, bedrooms: r.bedrooms ?? null, bathrooms: r.bathrooms ?? null }),
  );

  // Countries come from the form's own pick or from the hotel / resort / destination rows resolved above.
  const countryIds = new Set(ids.countries);
  for (const row of [...names.accommodations.values(), ...names.resorts.values(), ...names.destinations.values()]) {
    if (row.countryId) countryIds.add(row.countryId);
  }
  if (countryIds.size > 0) {
    const countries = await lookupService.getCountries({ ids: [...countryIds] });
    names.countries = byId(countries, (r) => r.country_name);
  }
  return names;
}

export const communityPostDetailsService = {
  /**
   * The popup's data for one post: the same visibility as the feed (active, travel date not past), catalogue ids as names,
   * nothing agency-private (no commission, no internal ids). A scraped deal (no saved form) gets only its plain columns.
   */
  async getDetails(id: string): Promise<CommunityPostDetails> {
    const post = await communityPostRepository.findVisibleById(id);
    if (!post) throw new AppError(NOT_AVAILABLE, 404);
    const ids = collectDetailIds(post.form_values && Object.keys(post.form_values).length > 0 ? post.form_values : null);
    return buildPostDetails(post, await resolveNames(ids));
  },
};
