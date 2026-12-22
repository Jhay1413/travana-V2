import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { jsonMapperRepository } from './json-mapper.repository';
import { jsonMapperService } from './json-mapper.service';
import { geoInferenceAiService } from './geo-inference.ai.service';

// A name that matches an item the Super Admin HID must leave the field blank and must not create a duplicate.

vi.mock('./json-mapper.repository', () => ({
  jsonMapperRepository: {
    findCountryByNames: vi.fn(), findCountryById: vi.fn(), findDestinationByName: vi.fn(), findResortByName: vi.fn(), findAccommodationByName: vi.fn(),
    getHierarchyFromAccommodation: vi.fn(), findBoardBasisByType: vi.fn(), findCatalogueOperatorByName: vi.fn(),
    findAirportByCodeOrName: vi.fn(), findRoomTypeByName: vi.fn(), findLodgeByCode: vi.fn(), findLodgeByName: vi.fn(),
    findParkByName: vi.fn(), findParkByCode: vi.fn(), createCountry: vi.fn(), createDestination: vi.fn(), createResort: vi.fn(),
    createAccommodation: vi.fn(), createBoardBasis: vi.fn(), createCatalogueOperator: vi.fn(), createRoomType: vi.fn(),
    createAirport: vi.fn(), createPark: vi.fn(), createLodge: vi.fn(),
  },
}));
vi.mock('../../settings/cruise/cruise.repository', () => ({ cruiseSettingsRepository: {} }));
vi.mock('../tour-operator/tour-operator-link.service', () => ({
  tourOperatorLinkService: { ensureLinkForOrg: vi.fn(), isOperatorLinked: vi.fn(), findLinkedOperatorByName: vi.fn() },
}));
vi.mock('../../settings/catalogue-history/catalogue-history.record', () => ({ recordCatalogueCreates: vi.fn() }));
vi.mock('./geo-inference.ai.service', () => ({ geoInferenceAiService: { inferHierarchy: vi.fn() } }));

const repo = jsonMapperRepository as unknown as Record<string, Mock>;
const infer = geoInferenceAiService.inferHierarchy as unknown as Mock;

const INPUT = { country: 'Spain', destination: 'Gran Canaria', resort: 'Puerto Rico', accommodation: 'Cala Nova' };

beforeEach(() => {
  vi.resetAllMocks();
  repo.findCountryByNames.mockResolvedValue({ id: 'country-es', is_active: true });
  repo.findDestinationByName.mockResolvedValue({ id: 'dest-gc', is_active: true });
  repo.findResortByName.mockResolvedValue({ id: 'resort-pr', is_active: true });
  repo.findAccommodationByName.mockResolvedValue(null);
  repo.createAccommodation.mockResolvedValue({ id: 'acc-new' });
  infer.mockResolvedValue(null);
});

function expectNothingCreated() {
  for (const name of ['createCountry', 'createDestination', 'createResort', 'createAccommodation', 'createBoardBasis', 'createRoomType']) {
    expect(repo[name]).not.toHaveBeenCalled();
  }
}

describe('hidden board basis and room type', () => {
  it('leaves a hidden board basis blank and does not create a duplicate', async () => {
    repo.findBoardBasisByType.mockResolvedValue({ id: 'b1', type: 'All Inclusive', is_active: false });
    const result = await jsonMapperService.mapJsonToIds({ boardBasis: 'All Inclusive' });
    expect(result.boardBasisId).toBe('');
    expect(result.warnings.join(' ')).toContain('hidden');
    expect(repo.createBoardBasis).not.toHaveBeenCalled();
  });

  it('leaves a hidden room type blank and does not create a duplicate', async () => {
    repo.findRoomTypeByName.mockResolvedValue({ id: 'rt1', name: 'Double', is_active: false });
    const result = await jsonMapperService.mapJsonToIds({ roomType: 'Double' });
    expect(result.roomTypeId).toBe('');
    expect(repo.createRoomType).not.toHaveBeenCalled();
  });

  it('still picks a visible match and creates a genuinely missing one', async () => {
    repo.findBoardBasisByType.mockResolvedValue({ id: 'b1', is_active: true });
    expect((await jsonMapperService.mapJsonToIds({ boardBasis: 'HB' })).boardBasisId).toBe('b1');
    repo.findBoardBasisByType.mockResolvedValue(null);
    repo.createBoardBasis.mockResolvedValue({ id: 'b2' });
    expect((await jsonMapperService.mapJsonToIds({ boardBasis: 'Odd' })).boardBasisId).toBe('b2');
  });
});

describe('hidden places in the accommodation chain', () => {
  it('a hidden hotel found by name blanks the whole chain and creates nothing', async () => {
    repo.findAccommodationByName.mockResolvedValue({ id: 'acc-1', is_active: false });
    repo.getHierarchyFromAccommodation.mockResolvedValue({ accommodation: {}, resort: { id: 'r', is_active: true }, destination: { id: 'd', is_active: true }, country: { id: 'c', is_active: true } });
    const result = await jsonMapperService.mapJsonToIds(INPUT);
    expect(result).toMatchObject({ accommodationId: '', resortId: '', destinationId: '', countryId: '' });
    expectNothingCreated();
  });

  it('a visible hotel under a hidden country is hidden too', async () => {
    repo.findAccommodationByName.mockResolvedValue({ id: 'acc-1', is_active: true });
    repo.getHierarchyFromAccommodation.mockResolvedValue({ accommodation: {}, resort: { id: 'r', is_active: true }, destination: { id: 'd', is_active: true }, country: { id: 'c', is_active: false } });
    const result = await jsonMapperService.mapJsonToIds(INPUT);
    expect(result.accommodationId).toBe('');
    expect(result.countryId).toBe('');
  });

  it('a hidden country on the scraped chain blanks everything and creates no duplicate country or hotel', async () => {
    repo.findCountryByNames.mockResolvedValue({ id: 'country-es', is_active: false });
    const result = await jsonMapperService.mapJsonToIds(INPUT);
    expect(result).toMatchObject({ accommodationId: '', resortId: '', destinationId: '', countryId: '' });
    expect(result.warnings.join(' ')).toContain('hidden');
    expect(repo.findDestinationByName).not.toHaveBeenCalled();
    expectNothingCreated();
  });

  it('a hidden destination keeps the visible country but blanks the rest', async () => {
    repo.findDestinationByName.mockResolvedValue({ id: 'dest-gc', is_active: false });
    const result = await jsonMapperService.mapJsonToIds(INPUT);
    expect(result).toMatchObject({ countryId: 'country-es', destinationId: '', resortId: '', accommodationId: '' });
    expectNothingCreated();
  });

  it('a hidden resort keeps country and destination but blanks resort and hotel', async () => {
    repo.findResortByName.mockResolvedValue({ id: 'resort-pr', is_active: false });
    const result = await jsonMapperService.mapJsonToIds(INPUT);
    expect(result).toMatchObject({ countryId: 'country-es', destinationId: 'dest-gc', resortId: '', accommodationId: '' });
    expectNothingCreated();
  });

  it('a hidden hotel inside the resort is left blank, not re-created', async () => {
    repo.findAccommodationByName.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'acc-h', is_active: false });
    const result = await jsonMapperService.mapJsonToIds(INPUT);
    expect(result.accommodationId).toBe('');
    expect(result.resortId).toBe('resort-pr');
    expect(repo.createAccommodation).not.toHaveBeenCalled();
  });

  it('visible places behave exactly as before', async () => {
    const result = await jsonMapperService.mapJsonToIds(INPUT);
    expect(result).toMatchObject({ accommodationId: 'acc-new', resortId: 'resort-pr', destinationId: 'dest-gc', countryId: 'country-es' });
  });
});

describe('hidden places on the lodge branch', () => {
  it('a hidden country blanks country, destination and resort without "not found" noise', async () => {
    repo.findCountryByNames.mockResolvedValue({ id: 'country-es', is_active: false });
    repo.createPark.mockResolvedValue({ id: 'park-1' });
    repo.createLodge.mockResolvedValue({ id: 'lodge-1' });
    const result = await jsonMapperService.mapJsonToIds({ country: 'Spain', destination: 'Gran Canaria', resort: 'Puerto Rico', lodgeName: 'Cabin', parkName: 'Park' });
    expect(result).toMatchObject({ countryId: '', destinationId: '', resortId: '' });
    expect(repo.findDestinationByName).not.toHaveBeenCalled();
    expect(result.warnings.join(' ')).not.toContain('not found');
  });

  it('the unscoped destination fallback never adopts an active destination whose country is hidden', async () => {
    repo.createPark.mockResolvedValue({ id: 'park-1' });
    repo.createLodge.mockResolvedValue({ id: 'lodge-1' });
    // Spain is visible, but the only "Gran Canaria" sits under a hidden country.
    repo.findDestinationByName.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'dest-x', country_id: 'country-hidden', is_active: true });
    repo.findCountryById.mockResolvedValue({ id: 'country-hidden', country_name: 'Atlantis', is_active: false });
    const result = await jsonMapperService.mapJsonToIds({ country: 'Spain', destination: 'Gran Canaria', resort: 'Puerto Rico', lodgeName: 'Cabin', parkName: 'Park' });
    expect(result).toMatchObject({ countryId: '', destinationId: '', resortId: '' });
    expect(repo.findResortByName).not.toHaveBeenCalled();
    expect(result.warnings.join(' ')).toContain('hidden');
  });

  it('without a resolved country, adopts the destination and its visible country', async () => {
    repo.createPark.mockResolvedValue({ id: 'park-1' });
    repo.createLodge.mockResolvedValue({ id: 'lodge-1' });
    repo.findDestinationByName.mockResolvedValue({ id: 'dest-x', country_id: 'country-ok', is_active: true });
    repo.findCountryById.mockResolvedValue({ id: 'country-ok', is_active: true });
    const result = await jsonMapperService.mapJsonToIds({ destination: 'Gran Canaria', lodgeName: 'Cabin', parkName: 'Park' });
    expect(result).toMatchObject({ countryId: 'country-ok', destinationId: 'dest-x' });
  });
});
