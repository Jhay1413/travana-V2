import { db } from '../config/database';
import {
  country,
  destination,
  resorts,
  accomodation_list,
  accomodation_type,
  board_basis,
  park,
  lodges,
  cottages,
  package_type,
  room_type,
  accommodation_images,
  lodge_images,
  cruise_line,
  cruise_ship,
  cruise_itenary,
} from '@shared/schema';
import { eq, ilike, and, or, isNull, gte, inArray, sql, getTableColumns, type SQL } from 'drizzle-orm';

// Pickers only offer rows the Super Admin has not hidden (is_active = true). Hiding a country, destination or
// resort also hides everything under it: a row is visible only when it AND every ancestor above it are active
// (a missing parent is fine; some rows have no destination or resort).
const countryVisible = (): SQL => eq(country.is_active, true);
const destinationVisible = (): SQL =>
  and(eq(destination.is_active, true), or(isNull(country.id), eq(country.is_active, true))) as SQL;
const resortVisible = (): SQL =>
  and(eq(resorts.is_active, true), or(isNull(destination.id), destinationVisible())) as SQL;
const accommodationVisible = (): SQL =>
  and(eq(accomodation_list.is_active, true), or(isNull(resorts.id), resortVisible())) as SQL;

function where(conditions: SQL[]): SQL | undefined {
  return conditions.length === 0 ? undefined : conditions.length === 1 ? conditions[0] : and(...conditions);
}

// `ids` fetches specific rows and OVERRIDES every other filter, hidden or not. These lookups are
// search-with-a-limit, so a value selected earlier (or set by an import) is usually outside the current window,
// or has since been hidden: a select cannot display an option it does not have, which leaves a correct value
// looking blank. Callers pass the selected id here to pull it in alongside the search results.
export const lookupRepository = {
  async getCountries(opts: { ids?: string[] } = {}) {
    const filter = opts.ids?.length ? inArray(country.id, opts.ids) : countryVisible();
    return db.select().from(country).where(filter).orderBy(country.country_name);
  },

  async getDestinations(opts: { countryId?: string; search?: string; limit?: number; ids?: string[] }) {
    const base = db
      .select(getTableColumns(destination))
      .from(destination)
      .leftJoin(country, eq(destination.country_id, country.id));
    if (opts.ids?.length) return base.where(inArray(destination.id, opts.ids));
    const conditions: SQL[] = [
      destinationVisible(),
      ...(opts.countryId ? [eq(destination.country_id, opts.countryId)] : []),
      ...(opts.search ? [ilike(destination.name, `%${opts.search}%`)] : []),
    ];
    const ordered = base.where(where(conditions)).orderBy(sql`lower(${destination.name})`);
    return opts.limit ? ordered.limit(opts.limit) : ordered;
  },

  async getResorts(opts: { destinationId?: string; countryId?: string; search?: string; limit?: number; ids?: string[] }) {
    const base = db
      .select({
        id: resorts.id,
        name: resorts.name,
        destination_id: resorts.destination_id,
        destination_name: destination.name,
        country_id: destination.country_id,
        transfer_minutes: resorts.transfer_minutes,
      })
      .from(resorts)
      .leftJoin(destination, eq(resorts.destination_id, destination.id))
      .leftJoin(country, eq(destination.country_id, country.id));
    if (opts.ids?.length) return base.where(inArray(resorts.id, opts.ids));
    const conditions: SQL[] = [
      resortVisible(),
      ...(opts.destinationId ? [eq(resorts.destination_id, opts.destinationId)] : []),
      ...(opts.countryId ? [eq(destination.country_id, opts.countryId)] : []),
      ...(opts.search ? [ilike(resorts.name, `%${opts.search}%`)] : []),
    ];
    const ordered = base.where(where(conditions)).orderBy(sql`lower(${resorts.name})`);
    return opts.limit ? ordered.limit(opts.limit) : ordered;
  },

  async getAccommodations(opts: { resortId?: string; destinationId?: string; countryId?: string; search?: string; limit?: number; ids?: string[] }) {
    const base = db
      .select({
        id: accomodation_list.id,
        name: accomodation_list.name,
        type_id: accomodation_list.type_id,
        description: accomodation_list.description,
        star_rating: accomodation_list.star_rating,
        resorts_id: accomodation_list.resorts_id,
        resort_name: resorts.name,
        destination_id: resorts.destination_id,
        destination_name: destination.name,
        country_id: destination.country_id,
      })
      .from(accomodation_list)
      .leftJoin(resorts, eq(accomodation_list.resorts_id, resorts.id))
      .leftJoin(destination, eq(resorts.destination_id, destination.id))
      .leftJoin(country, eq(destination.country_id, country.id));
    if (opts.ids?.length) return base.where(inArray(accomodation_list.id, opts.ids));
    const conditions: SQL[] = [
      accommodationVisible(),
      ...(opts.resortId ? [eq(accomodation_list.resorts_id, opts.resortId)] : []),
      ...(opts.destinationId ? [eq(resorts.destination_id, opts.destinationId)] : []),
      ...(opts.countryId ? [eq(destination.country_id, opts.countryId)] : []),
      ...(opts.search ? [ilike(accomodation_list.name, `%${opts.search}%`)] : []),
    ];
    const ordered = base.where(where(conditions)).orderBy(sql`lower(${accomodation_list.name})`);
    return opts.limit ? ordered.limit(opts.limit) : ordered;
  },

  async getBoardBasis(opts: { ids?: string[] } = {}) {
    const filter = opts.ids?.length ? inArray(board_basis.id, opts.ids) : eq(board_basis.is_active, true);
    return db.select().from(board_basis).where(filter).orderBy(board_basis.type);
  },

  async getParks(parkId?: string) {
    const query = db.select().from(park);
    return (parkId ? query.where(eq(park.id, parkId)) : query).orderBy(park.name);
  },

  async getLodges(parkId?: string) {
    const query = db.select().from(lodges);
    return (parkId ? query.where(eq(lodges.park_id, parkId)) : query).orderBy(lodges.lodge_name);
  },

  async getPackageTypes(opts: { ids?: string[] } = {}) {
    const allowedNames = ['Package Holiday', 'Cruise Package', 'Hot Tub Break', 'Hotel Only', 'Flight Only', 'Others'];
    // Compare trimmed, lower-cased and single-spaced, the same way the client matches type names.
    const normalise = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
    const allowed = new Set(allowedNames.map(normalise));
    const query = db.select().from(package_type);
    const rows = await (opts.ids?.length ? query.where(inArray(package_type.id, opts.ids)) : query).orderBy(package_type.name);
    // A hidden package type drops out of the list, but one asked for by id is always returned.
    return rows.filter((r) => allowed.has(normalise(r.name)) && (opts.ids?.length ? true : r.is_active !== false));
  },

  async getAccommodationTypes() {
    return db.select().from(accomodation_type).orderBy(accomodation_type.type);
  },

  async getCottages() {
    return db.select().from(cottages).orderBy(cottages.cottage_name);
  },

  async getRoomTypes(opts: { ids?: string[] } = {}) {
    const filter = opts.ids?.length ? inArray(room_type.id, opts.ids) : eq(room_type.is_active, true);
    return db.select().from(room_type).where(filter).orderBy(room_type.name);
  },

  async getAccommodationImages(accommodationId: string) {
    return db
      .select()
      .from(accommodation_images)
      .where(eq(accommodation_images.accommodation_id, accommodationId));
  },

  async getLodgeImages(lodgeId: string) {
    return db
      .select()
      .from(lodge_images)
      .where(eq(lodge_images.lodge_id, lodgeId));
  },

  async getCruiseLines() {
    return db.select().from(cruise_line).orderBy(cruise_line.name);
  },

  async getShips(cruiseLineId?: string) {
    const query = db.select().from(cruise_ship);
    return (cruiseLineId ? query.where(eq(cruise_ship.cruise_line_id, cruiseLineId)) : query).orderBy(cruise_ship.name);
  },

  async getCruiseItineraries(shipId: string) {
    // Only offer sailings from today onward — past sailing dates aren't bookable.
    const today = new Date().toISOString().slice(0, 10);
    return db
      .select()
      .from(cruise_itenary)
      .where(and(eq(cruise_itenary.ship_id, shipId), gte(cruise_itenary.date, today)))
      .orderBy(cruise_itenary.date);
  },
};
