import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The travel-data HTTP contract: who may read, who may export / import, and what the service is asked for.

vi.mock('./travel-data.service', () => ({
  travelDataService: {
    overview: vi.fn(), places: vi.fn(), hotels: vi.fn(), search: vi.fn(), types: vi.fn(), usageDetail: vi.fn(),
    exportCsv: vi.fn(), importCsv: vi.fn(),
  },
}));

import { errorHandler } from '../../middlewares/error.middleware';
import { travelDataService } from './travel-data.service';
import travelDataRoutes from './travel-data.routes';
import { viewerOf } from './travel-data.controller';

const svc = vi.mocked(travelDataService);
const ID = '5b0f6c1e-8f3a-4c1e-9d55-0a1f2b3c4d5e';

let server: Server;
let base: string;
let caller: { orgId: string; orgRole: string; orgRoles: string[] };

beforeAll(() => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { ...caller, branchId: null, user: { authType: 'password', userId: 'user-1' } });
    next();
  });
  app.use('/api/v2/travel-data', travelDataRoutes);
  app.use(errorHandler);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2/travel-data`;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  vi.resetAllMocks();
  caller = { orgId: 'org-a', orgRole: 'org_admin', orgRoles: ['org_admin'] };
});

describe('viewerOf', () => {
  it('counts one agency for agency staff and everything for a platform admin outside any agency', () => {
    expect(viewerOf({ orgId: 'org-a', orgRoles: ['org_admin'] } as never)).toEqual({ orgId: 'org-a', isPlatform: false });
    expect(viewerOf({ orgId: '', orgRoles: ['platform_admin'] } as never)).toEqual({ orgId: null, isPlatform: true });
  });
});

describe('read access', () => {
  it('lets an agency owner read, scoped to their agency', async () => {
    svc.overview.mockResolvedValue({ scope: 'agency' } as never);
    const res = await fetch(`${base}/overview`);
    expect(res.status).toBe(200);
    expect(svc.overview).toHaveBeenCalledWith({ orgId: 'org-a', isPlatform: false });
    expect(((await res.json()) as { data: { scope: string } }).data.scope).toBe('agency');
  });

  it('lets a platform admin outside any agency read platform totals', async () => {
    caller = { orgId: '', orgRole: 'platform_admin', orgRoles: ['platform_admin'] };
    svc.overview.mockResolvedValue({} as never);
    expect((await fetch(`${base}/overview`)).status).toBe(200);
    expect(svc.overview).toHaveBeenCalledWith({ orgId: null, isPlatform: true });
  });

  it.each(['agent', 'branch_manager', 'homeworker'])('refuses %s', async (role) => {
    caller = { orgId: 'org-a', orgRole: role, orgRoles: [role] };
    expect((await fetch(`${base}/overview`)).status).toBe(403);
    expect((await fetch(`${base}/types/room-types`)).status).toBe(403);
    expect(svc.overview).not.toHaveBeenCalled();
  });

  it('validates query and params before the service is reached', async () => {
    expect((await fetch(`${base}/places`)).status).toBe(400);
    expect((await fetch(`${base}/types/tags`)).status).toBe(400);
    expect((await fetch(`${base}/usage/airport/${ID}`)).status).toBe(400);
    expect(svc.places).not.toHaveBeenCalled();
  });

  it('passes hotel filters and paging to the service', async () => {
    svc.hotels.mockResolvedValue({ rows: [], total: 0, page: 2, pageSize: 10 });
    await fetch(`${base}/hotels?filter=no_rooms&page=2&pageSize=10&search=sol`);
    expect(svc.hotels).toHaveBeenCalledWith(
      { filter: 'no_rooms', search: 'sol', countryId: undefined, page: 2, pageSize: 10 },
      { orgId: 'org-a', isPlatform: false },
    );
    svc.hotels.mockClear();
    await fetch(`${base}/resorts/${ID}/hotels`);
    expect(svc.hotels).toHaveBeenCalledWith(expect.objectContaining({ resortId: ID }), expect.anything());
  });
});

describe('export and import are Super Admin only', () => {
  it('refuses an agency owner', async () => {
    expect((await fetch(`${base}/export.csv`)).status).toBe(403);
    const res = await fetch(`${base}/import`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ csv: 'country\nSpain', commit: false }) });
    expect(res.status).toBe(403);
    expect(svc.importCsv).not.toHaveBeenCalled();
    expect(svc.exportCsv).not.toHaveBeenCalled();
  });

  it('serves the export as a CSV download for a platform admin', async () => {
    caller = { orgId: '', orgRole: 'platform_admin', orgRoles: ['platform_admin'] };
    svc.exportCsv.mockResolvedValue('country\nSpain\n');
    const res = await fetch(`${base}/export.csv`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toContain('travel-data.csv');
    expect(await res.text()).toBe('country\nSpain\n');
  });

  it('runs the import with the caller as the change-log actor', async () => {
    caller = { orgId: '', orgRole: 'platform_admin', orgRoles: ['platform_admin'] };
    svc.importCsv.mockResolvedValue({ committed: false } as never);
    const res = await fetch(`${base}/import`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ csv: 'country\nSpain', commit: false }) });
    expect(res.status).toBe(200);
    expect(svc.importCsv).toHaveBeenCalledWith('country\nSpain', false, { userId: 'user-1', orgId: null });
    const bad = await fetch(`${base}/import`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ csv: 'x' }) });
    expect(bad.status).toBe(400);
  });
});
