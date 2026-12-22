import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./travel-data.repository', () => ({
  travelDataRepository: {
    countries: vi.fn(), rollups: vi.fn(), totals: vi.fn(), typeCounts: vi.fn(), findCountry: vi.fn(),
    destinationsOfCountry: vi.fn(), resortsOfDestinations: vi.fn(), hotelCountsByResort: vi.fn(), missingHotelCountsByResort: vi.fn(), airportsByDestination: vi.fn(),
    hotels: vi.fn(), hotelLinkIds: vi.fn(), search: vi.fn(), typeRows: vi.fn(), findName: vi.fn(), exportRows: vi.fn(),
    existingPlaces: vi.fn(), commitImport: vi.fn(),
  },
}));
vi.mock('./travel-usage.repository', () => ({
  travelUsageRepository: { placeUsage: vi.fn(), typeUsage: vi.fn(), hotelTicks: vi.fn(), children: vi.fn() },
}));
vi.mock('../../settings/catalogue-history/catalogue-history.record', () => ({ recordCatalogueCreates: vi.fn() }));

import { recordCatalogueCreates } from '../../settings/catalogue-history/catalogue-history.record';
import { travelDataRepository } from './travel-data.repository';
import { travelUsageRepository } from './travel-usage.repository';
import { travelDataService } from './travel-data.service';

const repo = vi.mocked(travelDataRepository);
const usage = vi.mocked(travelUsageRepository);
const record = vi.mocked(recordCatalogueCreates);

const AGENCY = { orgId: 'org-a', isPlatform: false };
const PLATFORM = { orgId: null, isPlatform: true };
const actor = { userId: 'u1', orgId: null };

beforeEach(() => {
  vi.resetAllMocks();
  usage.placeUsage.mockResolvedValue(new Map());
  usage.typeUsage.mockResolvedValue(new Map());
  usage.hotelTicks.mockResolvedValue(new Map());
  usage.children.mockResolvedValue({});
  repo.existingPlaces.mockResolvedValue({ countries: [], destinations: [], resorts: [], hotels: [] });
});

describe('overview', () => {
  const country = { id: 'c1', country_name: 'Spain', country_code: 'ES', currency: 'EUR', passport_rule: 'Valid', is_active: false };

  beforeEach(() => {
    repo.countries.mockResolvedValue([country] as never);
    repo.rollups.mockResolvedValue({ destinations: new Map([['c1', 3]]), resorts: new Map([['c1', 9]]), hotels: new Map([['c1', 40]]), airports: new Map([['c1', 2]]), missingHotels: new Map([['c1', 7]]) });
    repo.totals.mockResolvedValue({ countries: 1, destinations: 3, resorts: 9, hotels: 40, hidden: 1, hotelsWithoutStars: 5, hotelsWithoutBoards: 6, hotelsWithoutRooms: 7, hotelsMissingDetails: 9, hiddenByLevel: { countries: 0, destinations: 1, resorts: 0, hotels: 0 } });
    repo.typeCounts.mockResolvedValue({ 'board-basis': 4, 'room-types': 5, 'package-types': 6 });
  });

  it('shows an agency only its own usage counts', async () => {
    usage.placeUsage.mockResolvedValue(new Map([['c1', { quotes: 2, bookings: 1, enquiries: 0 }]]));
    const result = await travelDataService.overview(AGENCY);
    expect(usage.placeUsage).toHaveBeenCalledWith('country', null, 'org-a');
    expect(result.scope).toBe('agency');
    expect(result.countries[0]).toMatchObject({
      name: 'Spain', code: 'ES', currency: 'EUR', passportRule: 'Valid', isActive: false,
      destinationCount: 3, resortCount: 9, hotelCount: 40, hotelsMissingDetails: 7, airportCount: 2, usage: { quotes: 2, bookings: 1, enquiries: 0 },
    });
  });

  it('gives a platform admin platform totals', async () => {
    const result = await travelDataService.overview(PLATFORM);
    expect(usage.placeUsage).toHaveBeenCalledWith('country', null, null);
    expect(result.scope).toBe('platform');
    expect(result.countries[0].usage).toEqual({ quotes: 0, bookings: 0, enquiries: 0 });
    expect(result.types['room-types']).toBe(5);
  });
});

describe('places', () => {
  it('404s for an unknown country', async () => {
    repo.findCountry.mockResolvedValue(null);
    await expect(travelDataService.places('c1', AGENCY)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('nests resorts under destinations with counts, airports and the viewer-scoped usage', async () => {
    repo.findCountry.mockResolvedValue({ id: 'c1' } as never);
    repo.destinationsOfCountry.mockResolvedValue([{ id: 'd1', name: 'Costa', type: 'Beach', country_id: 'c1', is_active: true }] as never);
    repo.resortsOfDestinations.mockResolvedValue([{ id: 'r1', name: 'Calpe', destination_id: 'd1', transfer_minutes: 30, is_active: true }] as never);
    repo.airportsByDestination.mockResolvedValue(new Map([['d1', [{ id: 'a1', code: 'ALC', name: 'Alicante' }]]]));
    repo.hotelCountsByResort.mockResolvedValue(new Map([['r1', 12]]));
    repo.missingHotelCountsByResort.mockResolvedValue(new Map([['r1', 5]]));
    usage.placeUsage.mockImplementation(async (level) => new Map([[level === 'resort' ? 'r1' : 'd1', { quotes: 1, bookings: 0, enquiries: 0 }]]));

    const result = await travelDataService.places('c1', AGENCY);
    expect(usage.placeUsage).toHaveBeenCalledWith('destination', ['d1'], 'org-a');
    expect(usage.placeUsage).toHaveBeenCalledWith('resort', ['r1'], 'org-a');
    expect(result.destinations[0]).toMatchObject({
      name: 'Costa', airports: [{ code: 'ALC' }], resortCount: 1, hotelCount: 12, hotelsMissingDetails: 5, usage: { quotes: 1 },
      resorts: [{ name: 'Calpe', transferMinutes: 30, hotelCount: 12, hotelsMissingDetails: 5, usage: { quotes: 1 } }],
    });
  });
});

describe('hotels', () => {
  it('pages server-side, caps the page size and attaches link ids and usage', async () => {
    repo.hotels.mockResolvedValue({
      rows: [{ id: 'h1', name: 'Sol', description: null, starRating: 4, isActive: true, accommodationTypeId: null, accommodationTypeName: null,
        resortId: 'r1', resortName: 'Calpe', destinationId: 'd1', destinationName: 'Costa', countryId: 'c1', countryName: 'Spain' }],
      total: 61,
    });
    repo.hotelLinkIds.mockResolvedValue({ boards: new Map([['h1', ['b2', 'b1']]]), rooms: new Map() });
    usage.placeUsage.mockResolvedValue(new Map([['h1', { quotes: 0, bookings: 2, enquiries: 0 }]]));

    const page = await travelDataService.hotels({ resortId: 'r1', search: ' sol ', page: 2, pageSize: 500 }, AGENCY);
    expect(repo.hotels).toHaveBeenCalledWith({ resortId: 'r1', countryId: undefined, filter: 'all', orgId: 'org-a', missingFirst: false, search: 'sol', page: 2, pageSize: 100 });
    expect(usage.placeUsage).toHaveBeenCalledWith('hotel', ['h1'], 'org-a');
    // The All hotels list (no resort) puts hotels missing details first; a resort's own list stays A to Z.
    await travelDataService.hotels({}, AGENCY);
    expect(repo.hotels).toHaveBeenLastCalledWith(expect.objectContaining({ missingFirst: true }));
    expect(page).toMatchObject({ total: 61, page: 2, pageSize: 100 });
    expect(page.rows[0]).toMatchObject({ boardBasisIds: ['b1', 'b2'], roomTypeIds: [], usage: { bookings: 2 } });
  });
});

describe('search and usage detail', () => {
  it('ignores a one-letter search and caps results at 25', async () => {
    expect(await travelDataService.search('a')).toEqual([]);
    expect(repo.search).not.toHaveBeenCalled();
    repo.search.mockResolvedValue(Array.from({ length: 40 }, (_, i) => ({ level: 'hotel', id: String(i), name: 'n' })) as never);
    expect(await travelDataService.search('sol')).toHaveLength(25);
  });

  it('404s for an unknown item and reports hotels ticking a room type', async () => {
    repo.findName.mockResolvedValue(null);
    await expect(travelDataService.usageDetail('hotel', 'x', AGENCY)).rejects.toMatchObject({ statusCode: 404 });

    repo.findName.mockResolvedValue('Double');
    usage.typeUsage.mockResolvedValue(new Map([['rt', { quotes: 1, bookings: 0, enquiries: 0 }]]));
    usage.hotelTicks.mockResolvedValue(new Map([['rt', 3]]));
    const detail = await travelDataService.usageDetail('room-types', 'rt', PLATFORM);
    expect(usage.typeUsage).toHaveBeenCalledWith('room-types', ['rt'], null);
    expect(detail).toMatchObject({ scope: 'platform', name: 'Double', hotelsTicking: 3, usage: { quotes: 1 }, children: {} });
  });
});

describe('types', () => {
  it('adds hotel tick counts for boards and rooms but not for package types', async () => {
    repo.typeRows.mockResolvedValue([{ id: 'b1', name: 'HB', code: null, description: null, isActive: true }]);
    usage.hotelTicks.mockResolvedValue(new Map([['b1', 8]]));
    const boards = await travelDataService.types('board-basis', AGENCY);
    expect(boards[0]).toMatchObject({ kind: 'board-basis', hotelCount: 8 });
    expect(usage.typeUsage).toHaveBeenCalledWith('board-basis', null, 'org-a');
    await travelDataService.types('package-types', AGENCY);
    expect(usage.hotelTicks).toHaveBeenCalledTimes(1);
  });
});

describe('export and import', () => {
  it('exports a header plus one row per hotel and defuses spreadsheet formulas', async () => {
    repo.exportRows.mockResolvedValue([
      { country: 'Spain', countryCode: 'ES', currency: 'EUR', destination: 'Costa', destinationType: null, resort: 'Calpe', transferMinutes: 30, hotel: '=SUM(A1)', starRating: 4 },
    ]);
    const csv = await travelDataService.exportCsv();
    const lines = csv.trim().split(/\r?\n/);
    expect(lines[0]).toBe('country,country_code,currency,destination,destination_type,resort,transfer_minutes,hotel,star_rating');
    expect(lines[1]).toBe("Spain,ES,EUR,Costa,,Calpe,30,'=SUM(A1),4");
  });

  it('guards tab and carriage-return starts too, and a round trip restores the original name', async () => {
    repo.exportRows.mockResolvedValue([
      { country: 'Spain', countryCode: null, currency: null, destination: '\tTab', destinationType: null, resort: '@Calpe', transferMinutes: null, hotel: '-Sol', starRating: null },
    ]);
    const exported = await travelDataService.exportCsv();
    expect(exported).toContain("'\tTab");
    expect(exported).toContain("'@Calpe");
    expect(exported).toContain("'-Sol");
    repo.commitImport.mockResolvedValue({ countries: [], destinations: [], resorts: [], hotels: [] });
    await travelDataService.importCsv(exported, true, actor);
    const plan = repo.commitImport.mock.calls[0][0];
    expect(plan.destinations[0].name).toBe('Tab');
    expect(plan.resorts[0].name).toBe('@Calpe');
    expect(plan.hotels[0].name).toBe('-Sol');
  });

  const csv = 'country,destination,resort,hotel\nSpain,Costa,Calpe,Sol\n';

  it('previews without writing anything', async () => {
    const result = await travelDataService.importCsv(csv, false, actor);
    expect(result.committed).toBe(false);
    expect(result.summary.added).toEqual({ country: 1, destination: 1, resort: 1, hotel: 1 });
    expect(repo.commitImport).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it('commits the plan and records the creates in the change log', async () => {
    repo.commitImport.mockResolvedValue({ countries: ['c'], destinations: ['d'], resorts: ['r'], hotels: ['h'] });
    const result = await travelDataService.importCsv(csv, true, actor);
    expect(result.committed).toBe(true);
    expect(repo.commitImport).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith('accommodation-list', ['h'], actor);
    expect(record).toHaveBeenCalledWith('countries', ['c'], actor);
  });

  it('refuses to commit a file with error rows, but previews it', async () => {
    const bad = 'country,destination,resort\nSpain,,Calpe\n';
    expect((await travelDataService.importCsv(bad, false, actor)).summary.errors).toBe(1);
    await expect(travelDataService.importCsv(bad, true, actor)).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.commitImport).not.toHaveBeenCalled();
  });

  it('rejects a CSV with no country column or no rows', async () => {
    await expect(travelDataService.importCsv('name\nx\n', false, actor)).rejects.toMatchObject({ statusCode: 400 });
    await expect(travelDataService.importCsv('country\n', false, actor)).rejects.toMatchObject({ statusCode: 400 });
  });
});
