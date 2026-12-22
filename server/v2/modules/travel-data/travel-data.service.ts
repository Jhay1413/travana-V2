import Papa from 'papaparse';
import {
  TRAVEL_CSV_COLUMNS,
  type TravelCountryRow, type TravelDestinationNode, type TravelHotelFilter, type TravelHotelRow, type TravelImportResult,
  type TravelOverview, type TravelPage, type TravelPlacesResponse, type TravelResortRow, type TravelSearchHit,
  type TravelTypeKind, type TravelTypeRow, type TravelUsageCounts, type TravelUsageDetail, type TravelUsageLevel,
} from '@shared/travel-data/travel-data.contract';
import { AppError } from '../../utils/error-handler';
import { recordCatalogueCreates } from '../../settings/catalogue-history/catalogue-history.record';
import type { CatalogueActor } from '../../settings/catalogue-history/catalogue-history.types';
import { travelDataRepository, type HotelDbRow } from './travel-data.repository';
import { travelUsageRepository } from './travel-usage.repository';
import { EMPTY_USAGE, viewerScope, type TravelViewer } from './travel-data.types';
import { planImport, summariseImport, type CsvRecord } from './travel-import';

const usageOf = (map: Map<string, TravelUsageCounts>, id: string): TravelUsageCounts => ({ ...(map.get(id) ?? EMPTY_USAGE) });

export interface HotelListInput {
  filter?: TravelHotelFilter;
  search?: string;
  countryId?: string;
  page?: number;
  pageSize?: number;
}

/** A spreadsheet runs a cell that starts with = + - or @ as a formula; a leading quote makes it plain text. */
function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

const IMPORT_SLUGS = { countries: 'countries', destinations: 'destinations', resorts: 'resorts', hotels: 'accommodation-list' } as const;

export const travelDataService = {
  async overview(viewer: TravelViewer): Promise<TravelOverview> {
    const [countries, rollups, totals, types, usage] = await Promise.all([
      travelDataRepository.countries(),
      travelDataRepository.rollups(),
      travelDataRepository.totals(),
      travelDataRepository.typeCounts(),
      travelUsageRepository.placeUsage('country', null, viewer.orgId),
    ]);
    const rows: TravelCountryRow[] = countries.map((c) => ({
      id: c.id,
      name: c.country_name,
      code: c.country_code,
      currency: c.currency,
      passportRule: c.passport_rule,
      isActive: c.is_active,
      destinationCount: rollups.destinations.get(c.id) ?? 0,
      resortCount: rollups.resorts.get(c.id) ?? 0,
      hotelCount: rollups.hotels.get(c.id) ?? 0,
      hotelsMissingDetails: rollups.missingHotels.get(c.id) ?? 0,
      airportCount: rollups.airports.get(c.id) ?? 0,
      usage: usageOf(usage, c.id),
    }));
    return { scope: viewerScope(viewer), totals, countries: rows, types };
  },

  async places(countryId: string, viewer: TravelViewer): Promise<TravelPlacesResponse> {
    if (!(await travelDataRepository.findCountry(countryId))) throw new AppError('Country not found', 404);
    const destinations = await travelDataRepository.destinationsOfCountry(countryId);
    const destinationIds = destinations.map((d) => d.id);
    const resortRows = await travelDataRepository.resortsOfDestinations(destinationIds);
    const resortIds = resortRows.map((r) => r.id);
    const [airports, hotelCounts, missingCounts, destUsage, resortUsage] = await Promise.all([
      travelDataRepository.airportsByDestination(destinationIds),
      travelDataRepository.hotelCountsByResort(resortIds),
      travelDataRepository.missingHotelCountsByResort(resortIds),
      travelUsageRepository.placeUsage('destination', destinationIds, viewer.orgId),
      travelUsageRepository.placeUsage('resort', resortIds, viewer.orgId),
    ]);
    const resortsByDestination = new Map<string, TravelResortRow[]>();
    for (const r of resortRows) {
      if (!r.destination_id) continue;
      const row: TravelResortRow = {
        id: r.id,
        name: r.name,
        destinationId: r.destination_id,
        transferMinutes: r.transfer_minutes,
        isActive: r.is_active,
        hotelCount: hotelCounts.get(r.id) ?? 0,
        hotelsMissingDetails: missingCounts.get(r.id) ?? 0,
        usage: usageOf(resortUsage, r.id),
      };
      resortsByDestination.set(r.destination_id, [...(resortsByDestination.get(r.destination_id) ?? []), row]);
    }
    const nodes: TravelDestinationNode[] = destinations.map((d) => {
      const list = resortsByDestination.get(d.id) ?? [];
      return {
        id: d.id,
        name: d.name,
        type: d.type,
        countryId: d.country_id,
        isActive: d.is_active,
        airports: airports.get(d.id) ?? [],
        resortCount: list.length,
        hotelCount: list.reduce((sum, r) => sum + r.hotelCount, 0),
        hotelsMissingDetails: list.reduce((sum, r) => sum + r.hotelsMissingDetails, 0),
        usage: usageOf(destUsage, d.id),
        resorts: list,
      };
    });
    return { scope: viewerScope(viewer), countryId, destinations: nodes };
  },

  async hotels(input: HotelListInput & { resortId?: string }, viewer: TravelViewer): Promise<TravelPage<TravelHotelRow>> {
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25));
    const { rows, total } = await travelDataRepository.hotels({
      resortId: input.resortId,
      countryId: input.countryId,
      filter: input.filter ?? 'all',
      orgId: viewer.orgId,
      missingFirst: !input.resortId,
      search: input.search?.trim() || undefined,
      page,
      pageSize,
    });
    const ids = rows.map((r) => r.id);
    const [usage, links] = await Promise.all([
      travelUsageRepository.placeUsage('hotel', ids, viewer.orgId),
      travelDataRepository.hotelLinkIds(ids),
    ]);
    const mapped = rows.map((r: HotelDbRow): TravelHotelRow => ({
      ...r,
      boardBasisIds: [...(links.boards.get(r.id) ?? [])].sort(),
      roomTypeIds: [...(links.rooms.get(r.id) ?? [])].sort(),
      usage: usageOf(usage, r.id),
    }));
    return { rows: mapped, total, page, pageSize };
  },

  async search(q: string): Promise<TravelSearchHit[]> {
    const text = q.trim();
    if (text.length < 2) return [];
    const rows = await travelDataRepository.search(text, 10);
    return rows.slice(0, 25);
  },

  async types(kind: TravelTypeKind, viewer: TravelViewer): Promise<TravelTypeRow[]> {
    const [rows, usage, ticks] = await Promise.all([
      travelDataRepository.typeRows(kind),
      travelUsageRepository.typeUsage(kind, null, viewer.orgId),
      kind === 'package-types' ? Promise.resolve(new Map<string, number>()) : travelUsageRepository.hotelTicks(kind, null),
    ]);
    return rows.map((r) => ({ ...r, kind, hotelCount: ticks.get(r.id) ?? 0, usage: usageOf(usage, r.id) }));
  },

  async usageDetail(level: TravelUsageLevel, id: string, viewer: TravelViewer): Promise<TravelUsageDetail> {
    const name = await travelDataRepository.findName(level, id);
    if (name === null) throw new AppError('Not found', 404);
    const isType = level === 'board-basis' || level === 'room-types' || level === 'package-types';
    const usageMap = isType
      ? await travelUsageRepository.typeUsage(level, [id], viewer.orgId)
      : await travelUsageRepository.placeUsage(level, [id], viewer.orgId);
    const children = isType ? {} : await travelUsageRepository.children(level, id);
    const detail: TravelUsageDetail = { level, id, name, scope: viewerScope(viewer), usage: usageOf(usageMap, id), children };
    if (level === 'board-basis' || level === 'room-types') {
      detail.hotelsTicking = (await travelUsageRepository.hotelTicks(level, [id])).get(id) ?? 0;
    }
    return detail;
  },

  // ── Platform admin only ──────────────────────────────────────────────────
  async exportCsv(): Promise<string> {
    const rows = await travelDataRepository.exportRows();
    const data = rows.map((r) => [
      r.country, r.countryCode, r.currency, r.destination, r.destinationType, r.resort, r.transferMinutes, r.hotel, r.starRating,
    ].map(csvCell));
    return Papa.unparse({ fields: [...TRAVEL_CSV_COLUMNS], data });
  },

  /**
   * Preview (commit false) or write (commit true) the places and hotels a CSV would add. Never edits or deletes.
   * A commit refuses a file with any error row, so a half-understood file never lands half-applied.
   */
  async importCsv(csv: string, commit: boolean, actor: CatalogueActor): Promise<TravelImportResult> {
    const parsed = Papa.parse<CsvRecord>(csv, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase(),
    });
    const fatal = parsed.errors.find((e) => e.type === 'Delimiter' || e.type === 'Quotes');
    if (fatal) throw new AppError(`The CSV could not be read: ${fatal.message}`, 400);
    const headers = parsed.meta.fields ?? [];
    if (!headers.includes('country')) throw new AppError('The CSV needs a "country" column', 400);
    if (parsed.data.length === 0) throw new AppError('The CSV has no rows', 400);

    const existing = await travelDataRepository.existingPlaces();
    const { plan, rows } = planImport(parsed.data, existing);
    if (!commit) return summariseImport(rows, false);

    const errorCount = rows.filter((r) => r.action === 'error').length;
    if (errorCount > 0) throw new AppError(`Fix the ${errorCount} row${errorCount === 1 ? '' : 's'} with errors first, then import again`, 400);

    const created = await travelDataRepository.commitImport(plan);
    recordCatalogueCreates(IMPORT_SLUGS.countries, created.countries, actor);
    recordCatalogueCreates(IMPORT_SLUGS.destinations, created.destinations, actor);
    recordCatalogueCreates(IMPORT_SLUGS.resorts, created.resorts, actor);
    recordCatalogueCreates(IMPORT_SLUGS.hotels, created.hotels, actor);
    return summariseImport(rows, true);
  },
};
