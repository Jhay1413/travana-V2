import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./travel-usage.repository', () => ({
  travelUsageRepository: { placeUsage: vi.fn(), typeUsage: vi.fn(), hotelTicks: vi.fn(), children: vi.fn(), directReferences: vi.fn() },
}));

import { AppError } from '../../utils/error-handler';
import { travelUsageRepository } from './travel-usage.repository';
import { describeInUse, travelDeleteGuardService } from './travel-delete-guard.service';

const repo = vi.mocked(travelUsageRepository);
const ID = 'id-1';

beforeEach(() => {
  vi.resetAllMocks();
  repo.placeUsage.mockResolvedValue(new Map());
  repo.typeUsage.mockResolvedValue(new Map());
  repo.hotelTicks.mockResolvedValue(new Map());
  repo.children.mockResolvedValue({});
  repo.directReferences.mockResolvedValue(0);
});

async function failure(kind: Parameters<typeof travelDeleteGuardService.assertCanDelete>[0]): Promise<AppError> {
  try {
    await travelDeleteGuardService.assertCanDelete(kind, ID);
  } catch (e) {
    return e as AppError;
  }
  throw new Error('expected a 409');
}

describe('travelDeleteGuardService', () => {
  it('lets an unused place go and counts platform-wide (no agency filter)', async () => {
    await expect(travelDeleteGuardService.assertCanDelete('hotel', ID)).resolves.toBeUndefined();
    expect(repo.placeUsage).toHaveBeenCalledWith('hotel', [ID], null);
  });

  it('blocks a country that still has destinations and airports, with the children in the body', async () => {
    repo.children.mockResolvedValue({ destinations: 2, airports: 1 });
    const err = await failure('country');
    expect(err.statusCode).toBe(409);
    expect(err.code).toBe('IN_USE');
    expect(err.details).toMatchObject({ inUse: true, children: { destinations: 2, airports: 1 }, usage: { quotes: 0, bookings: 0, enquiries: 0 } });
    expect(err.message).toContain('2 destinations and 1 airport');
  });

  it('blocks a place used by quotes, bookings or enquiries and reports each count', async () => {
    repo.placeUsage.mockResolvedValue(new Map([[ID, { quotes: 3, bookings: 1, enquiries: 2 }]]));
    const err = await failure('resort');
    expect(err.details?.usage).toEqual({ quotes: 3, bookings: 1, enquiries: 2 });
    expect(err.message).toContain('3 quotes, 1 booking and 2 enquiries');
  });

  it('blocks a board basis that a hotel ticks even when nothing uses it, and reports both counts', async () => {
    repo.hotelTicks.mockResolvedValue(new Map([[ID, 4]]));
    const err = await failure('board-basis');
    expect(err.statusCode).toBe(409);
    expect(err.details).toMatchObject({ hotelsTicking: 4, usage: { quotes: 0, bookings: 0, enquiries: 0 } });
  });

  it('blocks a room type used on a quote even when no hotel ticks it', async () => {
    repo.typeUsage.mockResolvedValue(new Map([[ID, { quotes: 1, bookings: 0, enquiries: 0 }]]));
    const err = await failure('room-types');
    expect(err.details).toMatchObject({ hotelsTicking: 0, usage: { quotes: 1 } });
    expect(repo.typeUsage).toHaveBeenCalledWith('room-types', [ID], null);
  });

  it('lets an unticked, unused board basis go, and never asks hotels about package types', async () => {
    await expect(travelDeleteGuardService.assertCanDelete('board-basis', ID)).resolves.toBeUndefined();
    await travelDeleteGuardService.assertCanDelete('package-types', ID);
    expect(repo.hotelTicks).toHaveBeenCalledTimes(1);
  });

  it('blocks on an orphan link row that the joined counts cannot see (quote_id / booking_id NULL)', async () => {
    repo.directReferences.mockResolvedValue(2);
    const err = await failure('hotel');
    expect(err.statusCode).toBe(409);
    expect(err.details).toMatchObject({ inUse: true, references: 2, usage: { quotes: 0, bookings: 0, enquiries: 0 } });
    expect(err.message).toContain('2 records that refer to it');
    expect(repo.directReferences).toHaveBeenCalledWith('hotel', ID);
  });

  it('does not repeat the raw count when quotes / bookings / enquiries already explain the block', async () => {
    repo.placeUsage.mockResolvedValue(new Map([[ID, { quotes: 1, bookings: 0, enquiries: 0 }]]));
    repo.directReferences.mockResolvedValue(1);
    expect((await failure('resort')).details).not.toHaveProperty('references');
  });

  describe('guardedDelete', () => {
    it('runs the delete when nothing uses the row', async () => {
      const remove = vi.fn().mockResolvedValue(undefined);
      await travelDeleteGuardService.guardedDelete('country', ID, remove);
      expect(remove).toHaveBeenCalledTimes(1);
    });

    it('does not delete a row in use', async () => {
      repo.children.mockResolvedValue({ destinations: 1 });
      const remove = vi.fn();
      await expect(travelDeleteGuardService.guardedDelete('country', ID, remove)).rejects.toMatchObject({ statusCode: 409 });
      expect(remove).not.toHaveBeenCalled();
    });

    it('turns a foreign-key violation from a race into the same 409', async () => {
      const remove = vi.fn().mockRejectedValue(Object.assign(new Error('fk'), { code: '23503' }));
      repo.directReferences.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
      await expect(travelDeleteGuardService.guardedDelete('hotel', ID, remove)).rejects.toMatchObject({
        statusCode: 409, code: 'IN_USE', details: { inUse: true, references: 1 },
      });
    });

    it('also recognises a wrapped driver error and still answers 409 if the re-check fails', async () => {
      const remove = vi.fn().mockRejectedValue(Object.assign(new Error('wrapped'), { cause: { code: '23503' } }));
      repo.directReferences.mockResolvedValueOnce(0).mockRejectedValueOnce(new Error('db down'));
      await expect(travelDeleteGuardService.guardedDelete('resort', ID, remove)).rejects.toMatchObject({ statusCode: 409, code: 'IN_USE' });
    });

    it('rethrows any other database error untouched', async () => {
      const boom = new Error('boom');
      await expect(travelDeleteGuardService.guardedDelete('resort', ID, vi.fn().mockRejectedValue(boom))).rejects.toBe(boom);
    });
  });

  it('describes a single reason without "and"', () => {
    expect(describeInUse({ usage: { quotes: 1, bookings: 0, enquiries: 0 }, children: {} })).toBe('1 quote');
  });
});
