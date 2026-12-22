import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./lookup.service', () => ({
  lookupService: {
    getCountries: vi.fn(), getDestinations: vi.fn(), getResorts: vi.fn(), getAccommodations: vi.fn(), getBoardBasis: vi.fn(),
    getParks: vi.fn(), getLodges: vi.fn(), getPackageTypes: vi.fn(), getAccommodationTypes: vi.fn(), getCottages: vi.fn(),
    getRoomTypes: vi.fn(), getAccommodationImages: vi.fn(), getLodgeImages: vi.fn(), getCruiseLines: vi.fn(), getShips: vi.fn(),
    getCruiseItineraries: vi.fn(),
  },
}));

import { AppError } from '../utils/error-handler';
import { errorHandler } from '../middlewares/error.middleware';
import { lookupService } from './lookup.service';
import lookupRoutes from './lookup.routes';
import { parseIdsParam } from './lookup.validator';

const svc = vi.mocked(lookupService);
const A = '5b0f6c1e-8f3a-4c1e-9d55-0a1f2b3c4d5e';
const B = '6c1f7d2f-9a4b-4d2f-8e66-1b2a3c4d5e6f';

let server: Server;
let base: string;

beforeAll(() => {
  const app = express();
  app.use('/api/v2/lookup', lookupRoutes);
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2/lookup`;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe('parseIdsParam', () => {
  it('keeps uuids only', () => {
    expect(parseIdsParam(`${A}, ${B},nope`)).toEqual([A, B]);
    expect(parseIdsParam('nope')).toBeUndefined();
    expect(parseIdsParam('')).toBeUndefined();
    expect(parseIdsParam(undefined)).toBeUndefined();
  });
});

describe('lookup routes', () => {
  it('wraps rows in { success, data } as before', async () => {
    svc.getCountries.mockResolvedValue([{ id: A }] as never);
    const res = await fetch(`${base}/countries`);
    expect(await res.json()).toEqual({ success: true, data: [{ id: A }] });
  });

  it('passes ?ids= to every picker that supports it', async () => {
    for (const [path, fn] of [
      ['countries', svc.getCountries], ['destinations', svc.getDestinations], ['resorts', svc.getResorts],
      ['accommodations', svc.getAccommodations], ['board-basis', svc.getBoardBasis], ['room-types', svc.getRoomTypes],
      ['package-types', svc.getPackageTypes],
    ] as const) {
      fn.mockResolvedValue([] as never);
      await fetch(`${base}/${path}?ids=${A},${B}`);
      expect(fn).toHaveBeenCalledWith(expect.objectContaining({ ids: [A, B] }));
    }
  });

  it('parses the search filters and limit', async () => {
    svc.getAccommodations.mockResolvedValue([] as never);
    await fetch(`${base}/accommodations?resortId=${A}&search=sol&limit=20`);
    expect(svc.getAccommodations).toHaveBeenCalledWith({
      ids: undefined, resortId: A, destinationId: undefined, countryId: undefined, search: 'sol', limit: 20,
    });
  });

  it('answers empty without a service call when the image parent is missing', async () => {
    expect(await (await fetch(`${base}/accommodation-images`)).json()).toEqual({ success: true, data: [] });
    expect(svc.getAccommodationImages).not.toHaveBeenCalled();
  });

  it('turns service errors into the standard error body', async () => {
    svc.getBoardBasis.mockRejectedValue(new AppError('nope', 503));
    const res = await fetch(`${base}/board-basis`);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ success: false, message: 'nope' });
  });

  it('rejects a silly limit', async () => {
    expect((await fetch(`${base}/destinations?limit=abc`)).status).toBe(400);
  });
});
