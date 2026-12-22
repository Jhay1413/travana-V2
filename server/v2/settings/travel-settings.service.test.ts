import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../modules/travel-data/travel-delete-guard.service', () => ({
  travelDeleteGuardService: { guardedDelete: vi.fn() },
}));
vi.mock('../modules/travel-data/travel-hidden.service', () => ({
  travelHiddenService: { assertNotHidden: vi.fn() },
}));
vi.mock('./country/country.repository', () => ({
  countrySettingsRepository: { findAll: vi.fn(), findById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('./destination/destination.repository', () => ({
  destinationSettingsRepository: {
    findAll: vi.fn(), findById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), airportIds: vi.fn(), countAirports: vi.fn(),
  },
}));
vi.mock('./resort/resort.repository', () => ({
  resortSettingsRepository: { findAll: vi.fn(), findById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('./accommodation/accommodation.repository', () => ({
  accommodationSettingsRepository: {
    findAll: vi.fn(), findById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(),
    boardBasisIds: vi.fn(), roomTypeIds: vi.fn(), countBoardBasis: vi.fn(), countRoomTypes: vi.fn(),
  },
}));
vi.mock('./board-basis/board-basis.repository', () => ({
  boardBasisSettingsRepository: { findAll: vi.fn(), findById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('./room-type/room-type.repository', () => ({
  roomTypeSettingsRepository: { findAll: vi.fn(), findById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('./package-type/package-type.repository', () => ({
  packageTypeSettingsRepository: { findAll: vi.fn(), findById: vi.fn(), findByName: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));

import { AppError } from '../utils/error-handler';
import { travelDeleteGuardService } from '../modules/travel-data/travel-delete-guard.service';
import { travelHiddenService } from '../modules/travel-data/travel-hidden.service';
import { countrySettingsRepository } from './country/country.repository';
import { destinationSettingsRepository } from './destination/destination.repository';
import { resortSettingsRepository } from './resort/resort.repository';
import { accommodationSettingsRepository } from './accommodation/accommodation.repository';
import { boardBasisSettingsRepository } from './board-basis/board-basis.repository';
import { roomTypeSettingsRepository } from './room-type/room-type.repository';
import { packageTypeSettingsRepository } from './package-type/package-type.repository';
import { countrySettingsService } from './country/country.service';
import { destinationSettingsService } from './destination/destination.service';
import { resortSettingsService } from './resort/resort.service';
import { accommodationSettingsService } from './accommodation/accommodation.service';
import { boardBasisSettingsService } from './board-basis/board-basis.service';
import { roomTypeSettingsService } from './room-type/room-type.service';
import { packageTypeSettingsService } from './package-type/package-type.service';

const guard = vi.mocked(travelDeleteGuardService.guardedDelete);
const hidden = vi.mocked(travelHiddenService.assertNotHidden);
const A1 = '5b0f6c1e-8f3a-4c1e-9d55-0a1f2b3c4d5e';
const A2 = '6c1f7d2f-9a4b-4d2f-8e66-1b2a3c4d5e6f';

beforeEach(() => {
  vi.resetAllMocks();
});

describe('delete is guarded on every entity', () => {
  const cases = [
    ['country', () => countrySettingsService.remove('x'), countrySettingsRepository.remove],
    ['destination', () => destinationSettingsService.remove('x'), destinationSettingsRepository.remove],
    ['resort', () => resortSettingsService.remove('x'), resortSettingsRepository.remove],
    ['hotel', () => accommodationSettingsService.remove('x'), accommodationSettingsRepository.remove],
    ['board-basis', () => boardBasisSettingsService.remove('x'), boardBasisSettingsRepository.remove],
    ['room-types', () => roomTypeSettingsService.remove('x'), roomTypeSettingsRepository.remove],
    ['package-types', () => packageTypeSettingsService.remove('x'), packageTypeSettingsRepository.remove],
  ] as const;

  it.each(cases)('%s: deletes when the guard passes', async (kind, run, remove) => {
    guard.mockImplementation(async (_k, _id, doRemove) => doRemove());
    await run();
    expect(guard).toHaveBeenCalledWith(kind, 'x', expect.any(Function));
    expect(remove).toHaveBeenCalledWith('x');
  });

  it.each(cases)('%s: a 409 from the guard stops the delete', async (_kind, run, remove) => {
    guard.mockRejectedValue(new AppError('in use', 409, true, 'IN_USE', { inUse: true }));
    await expect(run()).rejects.toMatchObject({ statusCode: 409 });
    expect(remove).not.toHaveBeenCalled();
  });
});

describe('404s use the v2 AppError so the error middleware formats them', () => {
  it('country, resort, board basis, room type and package type', async () => {
    vi.mocked(countrySettingsRepository.update).mockResolvedValue(null);
    vi.mocked(resortSettingsRepository.findById).mockResolvedValue(null);
    vi.mocked(boardBasisSettingsRepository.update).mockResolvedValue(null);
    vi.mocked(roomTypeSettingsRepository.findById).mockResolvedValue(null);
    vi.mocked(packageTypeSettingsRepository.update).mockResolvedValue(null);
    for (const run of [
      () => countrySettingsService.update('x', {}),
      () => resortSettingsService.getById('x'),
      () => boardBasisSettingsService.update('x', {}),
      () => roomTypeSettingsService.findById('x'),
      () => packageTypeSettingsService.update('x', {}),
    ]) {
      await expect(run()).rejects.toMatchObject({ statusCode: 404 });
    }
  });
});

describe('resort and accommodation relation ids', () => {
  it('store "" as null', async () => {
    vi.mocked(resortSettingsRepository.create).mockResolvedValue({ id: 'r' } as never);
    await resortSettingsService.create({ name: 'R', destination_id: '' });
    expect(resortSettingsRepository.create).toHaveBeenCalledWith({ name: 'R', destination_id: null });

    vi.mocked(accommodationSettingsRepository.create).mockResolvedValue({ id: 'h' } as never);
    vi.mocked(accommodationSettingsRepository.boardBasisIds).mockResolvedValue([]);
    vi.mocked(accommodationSettingsRepository.roomTypeIds).mockResolvedValue([]);
    await accommodationSettingsService.create({ name: 'H', resorts_id: '', type_id: '' });
    expect(accommodationSettingsRepository.create).toHaveBeenCalledWith({ name: 'H', resorts_id: null, type_id: null }, { boardBasisIds: undefined, roomTypeIds: undefined });
  });
});

describe('destination airport links', () => {
  beforeEach(() => {
    vi.mocked(destinationSettingsRepository.airportIds).mockResolvedValue([A1, A2]);
  });

  it('replaces the airports in the same call as the column update', async () => {
    vi.mocked(destinationSettingsRepository.countAirports).mockResolvedValue(2);
    vi.mocked(destinationSettingsRepository.update).mockResolvedValue({ id: 'd', name: 'Costa' } as never);
    const result = await destinationSettingsService.update('d', { name: 'Costa', country_id: '', airport_ids: [A1, A2, A1] });
    expect(destinationSettingsRepository.update).toHaveBeenCalledWith('d', { name: 'Costa', country_id: null }, [A1, A2, A1]);
    expect(destinationSettingsRepository.countAirports).toHaveBeenCalledWith([A1, A2]);
    expect(result).toMatchObject({ airport_ids: [A1, A2] });
  });

  it('leaves the links alone when airport_ids is omitted, and clears them with []', async () => {
    vi.mocked(destinationSettingsRepository.update).mockResolvedValue({ id: 'd' } as never);
    await destinationSettingsService.update('d', { is_active: false });
    expect(destinationSettingsRepository.update).toHaveBeenLastCalledWith('d', { is_active: false }, undefined);
    await destinationSettingsService.update('d', { airport_ids: [] });
    expect(destinationSettingsRepository.update).toHaveBeenLastCalledWith('d', {}, []);
    expect(destinationSettingsRepository.countAirports).not.toHaveBeenCalled();
  });

  it('rejects an unknown airport with a 400 before writing', async () => {
    vi.mocked(destinationSettingsRepository.countAirports).mockResolvedValue(1);
    await expect(destinationSettingsService.update('d', { airport_ids: [A1, A2] })).rejects.toMatchObject({ statusCode: 400 });
    expect(destinationSettingsRepository.update).not.toHaveBeenCalled();
  });

  it('GET returns the airport ids with the row', async () => {
    vi.mocked(destinationSettingsRepository.findById).mockResolvedValue({ id: 'd', name: 'Costa' } as never);
    expect(await destinationSettingsService.getById('d')).toMatchObject({ name: 'Costa', airport_ids: [A1, A2] });
  });
});

describe('accommodation board and room links', () => {
  beforeEach(() => {
    vi.mocked(accommodationSettingsRepository.boardBasisIds).mockResolvedValue([A1]);
    vi.mocked(accommodationSettingsRepository.roomTypeIds).mockResolvedValue([A2]);
  });

  it('replaces both lists with the update and returns them', async () => {
    vi.mocked(accommodationSettingsRepository.countBoardBasis).mockResolvedValue(1);
    vi.mocked(accommodationSettingsRepository.countRoomTypes).mockResolvedValue(1);
    vi.mocked(accommodationSettingsRepository.update).mockResolvedValue({ id: 'h' } as never);
    const result = await accommodationSettingsService.update('h', { star_rating: 4, board_basis_ids: [A1], room_type_ids: [A2] });
    expect(accommodationSettingsRepository.update).toHaveBeenCalledWith('h', { star_rating: 4 }, { boardBasisIds: [A1], roomTypeIds: [A2] });
    expect(result).toMatchObject({ board_basis_ids: [A1], room_type_ids: [A2] });
  });

  it('rejects unknown boards or rooms with a 400', async () => {
    vi.mocked(accommodationSettingsRepository.countBoardBasis).mockResolvedValue(0);
    await expect(accommodationSettingsService.update('h', { board_basis_ids: [A1] })).rejects.toMatchObject({ statusCode: 400 });
    vi.mocked(accommodationSettingsRepository.countBoardBasis).mockResolvedValue(1);
    vi.mocked(accommodationSettingsRepository.countRoomTypes).mockResolvedValue(0);
    await expect(accommodationSettingsService.update('h', { board_basis_ids: [A1], room_type_ids: [A2] })).rejects.toMatchObject({ statusCode: 400 });
    expect(accommodationSettingsRepository.update).not.toHaveBeenCalled();
  });

  it('404s when the hotel does not exist', async () => {
    vi.mocked(accommodationSettingsRepository.update).mockResolvedValue(null);
    await expect(accommodationSettingsService.update('h', { name: 'x' })).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('quick-add never duplicates a hidden item', () => {
  const hiddenError = new AppError('X is hidden by Super Admin and can\'t be used', 409, true, 'TRAVEL_HIDDEN');

  beforeEach(() => {
    vi.mocked(countrySettingsRepository.create).mockResolvedValue({ id: 'c' } as never);
    vi.mocked(destinationSettingsRepository.create).mockResolvedValue({ id: 'd' } as never);
    vi.mocked(destinationSettingsRepository.airportIds).mockResolvedValue([]);
    vi.mocked(resortSettingsRepository.create).mockResolvedValue({ id: 'r' } as never);
    vi.mocked(accommodationSettingsRepository.create).mockResolvedValue({ id: 'h' } as never);
    vi.mocked(accommodationSettingsRepository.boardBasisIds).mockResolvedValue([]);
    vi.mocked(accommodationSettingsRepository.roomTypeIds).mockResolvedValue([]);
    vi.mocked(boardBasisSettingsRepository.create).mockResolvedValue({ id: 'b' } as never);
    vi.mocked(roomTypeSettingsRepository.create).mockResolvedValue({ id: 'rt' } as never);
  });

  const cases = [
    ['country', () => countrySettingsService.create({ country_name: 'Spain' }, { quickAdd: true }), countrySettingsRepository.create, ['country', 'Spain', undefined]],
    ['destination', () => destinationSettingsService.create({ name: 'Costa', country_id: A1 }, { quickAdd: true }), destinationSettingsRepository.create, ['destination', 'Costa', A1]],
    ['resort', () => resortSettingsService.create({ name: 'Calpe', destination_id: A1 }, { quickAdd: true }), resortSettingsRepository.create, ['resort', 'Calpe', A1]],
    ['hotel', () => accommodationSettingsService.create({ name: 'Sol', resorts_id: A1 }, { quickAdd: true }), accommodationSettingsRepository.create, ['hotel', 'Sol', A1]],
    ['board-basis', () => boardBasisSettingsService.create({ type: 'HB' }, { quickAdd: true }), boardBasisSettingsRepository.create, ['board-basis', 'HB', undefined]],
    ['room-types', () => roomTypeSettingsService.create({ name: 'Double' }, { quickAdd: true }), roomTypeSettingsRepository.create, ['room-types', 'Double', undefined]],
  ] as const;

  it.each(cases)('%s: checks the name within its parent and creates when it is not hidden', async (_k, run, create, args) => {
    await run();
    expect(hidden).toHaveBeenCalledWith(...args.filter((a) => a !== undefined));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each(cases)('%s: a TRAVEL_HIDDEN 409 stops the insert', async (_k, run, create) => {
    hidden.mockRejectedValue(hiddenError);
    await expect(run()).rejects.toMatchObject({ statusCode: 409, code: 'TRAVEL_HIDDEN' });
    expect(create).not.toHaveBeenCalled();
  });

  it('the Super Admin form (not a quick-add) skips the check', async () => {
    await countrySettingsService.create({ country_name: 'Spain', is_active: false });
    await resortSettingsService.create({ name: 'Calpe' }, { quickAdd: false });
    expect(hidden).not.toHaveBeenCalled();
  });
});
