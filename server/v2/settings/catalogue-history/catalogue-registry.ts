import {
  accomodation_list, accomodation_type, airport, board_basis, country, cottages, cruise_extra_item, cruise_itenary,
  cruise_line, cruise_ship, cruise_voyage, deletion_codes, destination, lodges, package_type, park, resorts,
  room_type, tags,
} from '@shared/schema';
import type { CatalogueAction, CatalogueEntry, CatalogueTarget } from './catalogue-history.types';

/** Columns that are bookkeeping, never part of a "what changed" diff. */
export const AUDIT_COLUMN_KEYS = new Set(['id', 'created_at', 'created_by', 'created_org_id', 'updated_at', 'updated_by']);

/** Every Data Management page except tour operators (which keeps its own overlay). Order = filter dropdown order. */
export const CATALOGUE_ENTRIES: CatalogueEntry[] = [
  { slug: 'countries', label: 'Countries', base: '/countries', table: country, labelKey: 'country_name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'destinations', label: 'Destinations', base: '/destinations', table: destination, labelKey: 'name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'resorts', label: 'Resorts', base: '/resorts', table: resorts, labelKey: 'name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'airports', label: 'Airports', base: '/airports', table: airport, labelKey: 'airport_name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'accommodation-list', label: 'Accommodations', base: '/accommodations', table: accomodation_list, labelKey: 'name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'accommodation-types', label: 'Accommodation Types', base: '/accommodation-types', table: accomodation_type, labelKey: 'type', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'board-basis', label: 'Board Basis', base: '/board-basis', table: board_basis, labelKey: 'type', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'room-types', label: 'Room Types', base: '/room-types', table: room_type, labelKey: 'name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'package-types', label: 'Package Types', base: '/package-types', table: package_type, labelKey: 'name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'parks', label: 'Parks', base: '/parks', table: park, labelKey: 'name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'lodges', label: 'Lodges', base: '/lodges', table: lodges, labelKey: 'lodge_name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'cottages', label: 'Cottages', base: '/cottages', table: cottages, labelKey: 'cottage_name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'cruise-lines', label: 'Cruise Lines', base: '/cruise/lines', table: cruise_line, labelKey: 'name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'cruise-ships', label: 'Cruise Ships', base: '/cruise/ships', table: cruise_ship, labelKey: 'name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'cruise-itineraries', label: 'Cruise Itineraries', base: '/cruise/itineraries', table: cruise_itenary, labelKey: 'itenary', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'cruise-voyages', label: 'Cruise Voyages', base: '/cruise-voyages', table: cruise_voyage, labelKey: 'description', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'cruise-extras', label: 'Cruise Extras', base: '/cruise-extras', table: cruise_extra_item, labelKey: 'name', createdAtKey: 'created_at', stampsCreatedAt: true },
  { slug: 'tags', label: 'Tags', base: '/tags', table: tags, labelKey: 'name', createdAtKey: 'createdAt', stampsCreatedAt: false },
  { slug: 'deletion-codes', label: 'Deletion Codes', base: '/deletion-codes', table: deletion_codes, labelKey: 'code', createdAtKey: 'created_at', stampsCreatedAt: false },
];

export function findCatalogueEntry(slug: string): CatalogueEntry | undefined {
  return CATALOGUE_ENTRIES.find((e) => e.slug === slug);
}

export const CATALOGUE_SLUGS = CATALOGUE_ENTRIES.map((e) => e.slug) as [string, ...string[]];

const WRITE_ACTIONS: Record<string, CatalogueAction> = { POST: 'create', PATCH: 'update', PUT: 'update', DELETE: 'delete' };

/**
 * Works out which catalogue entry a write request (relative to /api/v2/settings) touches.
 * Returns null for anything that is not a plain create / update / delete of a catalogue row
 * (reads, the changes endpoint, tour operators, logo uploads, quote tags...).
 */
export function resolveCatalogueTarget(method: string, path: string): CatalogueTarget | null {
  const action = WRITE_ACTIONS[method];
  if (!action) return null;
  const clean = path.replace(/\/+$/, '');
  for (const entry of CATALOGUE_ENTRIES) {
    if (action === 'create') {
      if (clean === entry.base) return { entry, action, entityId: null };
      continue;
    }
    if (!clean.startsWith(`${entry.base}/`)) continue;
    const rest = clean.slice(entry.base.length + 1);
    if (rest && !rest.includes('/')) return { entry, action, entityId: decodeURIComponent(rest) };
  }
  return null;
}
