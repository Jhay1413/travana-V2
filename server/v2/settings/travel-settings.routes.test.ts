import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The write contract of the settings routes the Travel data page edits: strict bodies, quick-add vs the full form,
// and the 409 "in use" body.

vi.mock('./destination/destination.service', () => ({
  destinationSettingsService: { list: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('./country/country.service', () => ({
  countrySettingsService: { findAll: vi.fn(), findById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('./room-type/room-type.service', () => ({
  roomTypeSettingsService: { findAll: vi.fn(), findById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));

import { AppError } from '../utils/error-handler';
import { errorHandler } from '../middlewares/error.middleware';
import { destinationSettingsService } from './destination/destination.service';
import { countrySettingsService } from './country/country.service';
import { roomTypeSettingsService } from './room-type/room-type.service';
import destinationRoutes from './destination/destination.routes';
import countryRoutes from './country/country.routes';
import roomTypeRoutes from './room-type/room-type.routes';

const dest = vi.mocked(destinationSettingsService);
const ID = '5b0f6c1e-8f3a-4c1e-9d55-0a1f2b3c4d5e';

let server: Server;
let base: string;
let roles: string[] = ['platform_admin'];

beforeAll(() => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { orgRoles: roles, orgRole: roles[0], orgId: 'org-a' });
    next();
  });
  app.use('/destinations', destinationRoutes);
  app.use('/countries', countryRoutes);
  app.use('/room-types', roomTypeRoutes);
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  vi.resetAllMocks();
  roles = ['platform_admin'];
});

const send = (method: string, path: string, body?: unknown) =>
  fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

describe('PATCH is strict', () => {
  it('accepts the destination fields and airport ids', async () => {
    dest.update.mockResolvedValue({ id: ID } as never);
    const res = await send('PATCH', `/destinations/${ID}`, { is_active: false, airport_ids: [ID] });
    expect(res.status).toBe(200);
    expect(dest.update).toHaveBeenCalledWith(ID, { is_active: false, airport_ids: [ID] });
  });

  it('refuses unknown keys, including audit columns', async () => {
    expect((await send('PATCH', `/destinations/${ID}`, { created_by: 'me' })).status).toBe(400);
    expect((await send('PATCH', `/countries/${ID}`, { updated_at: 'now' })).status).toBe(400);
    expect(dest.update).not.toHaveBeenCalled();
  });
});

describe('POST validates by caller', () => {
  it('holds agency staff to the quick-add fields', async () => {
    roles = ['agent'];
    vi.mocked(roomTypeSettingsService.create).mockResolvedValue({ id: ID } as never);
    expect((await send('POST', '/room-types', { name: 'Double' })).status).toBe(201);
    expect((await send('POST', '/room-types', { name: 'Double', is_active: false })).status).toBe(400);
    expect((await send('POST', '/room-types', { name: 'Double', code: 'DBL' })).status).toBe(400);
  });

  it('tells the service whether this is a quick-add, and surfaces the TRAVEL_HIDDEN 409', async () => {
    roles = ['agent'];
    vi.mocked(roomTypeSettingsService.create).mockResolvedValue({ id: ID } as never);
    await send('POST', '/room-types', { name: 'Double' });
    expect(roomTypeSettingsService.create).toHaveBeenLastCalledWith({ name: 'Double' }, { quickAdd: true });

    roles = ['platform_admin'];
    await send('POST', '/room-types', { name: 'Double' });
    expect(roomTypeSettingsService.create).toHaveBeenLastCalledWith({ name: 'Double' }, { quickAdd: false });

    roles = ['agent'];
    vi.mocked(roomTypeSettingsService.create).mockRejectedValue(new AppError("Double is hidden by Super Admin and can't be used", 409, true, 'TRAVEL_HIDDEN'));
    const res = await send('POST', '/room-types', { name: 'Double' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ success: false, message: "Double is hidden by Super Admin and can't be used", code: 'TRAVEL_HIDDEN' });
  });

  it('lets the Super Admin set the extra fields', async () => {
    vi.mocked(countrySettingsService.create).mockResolvedValue({ id: ID } as never);
    const res = await send('POST', '/countries', { country_name: 'Spain', currency: 'EUR', passport_rule: 'x', is_active: true });
    expect(res.status).toBe(201);
  });

  it('refuses a payload with no name', async () => {
    expect((await send('POST', '/countries', { currency: 'EUR' })).status).toBe(400);
  });
});

describe('DELETE', () => {
  it('answers 204 when the row can go', async () => {
    dest.remove.mockResolvedValue(undefined);
    expect((await send('DELETE', `/destinations/${ID}`)).status).toBe(204);
  });

  it('answers 409 with the in-use body the client reads', async () => {
    dest.remove.mockRejectedValue(
      new AppError('in use', 409, true, 'IN_USE', { inUse: true, children: { resorts: 2 }, usage: { quotes: 1, bookings: 0, enquiries: 0 } }),
    );
    const res = await send('DELETE', `/destinations/${ID}`);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false, message: 'in use', code: 'IN_USE', inUse: true, children: { resorts: 2 }, usage: { quotes: 1, bookings: 0, enquiries: 0 },
    });
  });

  it('rejects a malformed id', async () => {
    expect((await send('DELETE', '/destinations/not-a-uuid')).status).toBe(400);
  });
});
