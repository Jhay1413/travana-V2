import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

// Pickers hide what the Super Admin hid, and everything under a hidden country / destination / resort. `ids`
// returns the requested rows whatever their flags.

const captured = vi.hoisted(() => ({ wheres: [] as unknown[], joins: 0 }));

vi.mock('../config/database', () => {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  chain.from = self;
  chain.leftJoin = () => { captured.joins += 1; return chain; };
  chain.where = (clause: unknown) => { captured.wheres.push(clause); return chain; };
  chain.orderBy = self;
  chain.limit = self;
  chain.then = (resolve: (v: unknown[]) => unknown) => resolve([]);
  return { db: { select: () => chain } };
});

import { lookupRepository } from './lookup.repository';

const dialect = new PgDialect();
const text = (i = 0) => dialect.sqlToQuery(captured.wheres[i] as SQL);

beforeEach(() => {
  captured.wheres = [];
  captured.joins = 0;
});

describe('hidden items are left out of the pickers', () => {
  it('countries: only active ones', async () => {
    await lookupRepository.getCountries();
    expect(text().sql).toContain('"country_table"."is_active" = $1');
    expect(text().params).toEqual([true]);
  });

  it('destinations: the destination and its country must be active', async () => {
    await lookupRepository.getDestinations({ search: 'sol' });
    const { sql, params } = text();
    expect(sql).toContain('"destination_table"."is_active"');
    expect(sql).toContain('"country_table"."is_active"');
    expect(sql).toContain('"country_table"."id" is null');
    expect(params).toContain('%sol%');
  });

  it('resorts: the resort, its destination and the country must all be active', async () => {
    await lookupRepository.getResorts({ destinationId: 'd1' });
    const { sql } = text();
    expect(sql).toContain('"resorts_table"."is_active"');
    expect(sql).toContain('"destination_table"."is_active"');
    expect(sql).toContain('"country_table"."is_active"');
    expect(captured.joins).toBe(2);
  });

  it('accommodations: the hotel and its whole chain must be active', async () => {
    await lookupRepository.getAccommodations({ resortId: 'r1' });
    const { sql } = text();
    for (const table of ['accomodation_list_table', 'resorts_table', 'destination_table', 'country_table']) {
      expect(sql).toContain(`"${table}"."is_active"`);
    }
    expect(captured.joins).toBe(3);
  });

  it('board basis, room types: only active ones', async () => {
    await lookupRepository.getBoardBasis();
    await lookupRepository.getRoomTypes();
    expect(text(0).sql).toContain('"board_basis"."is_active"');
    expect(text(1).sql).toContain('"room_type"."is_active"');
  });
});

describe('ids override the hidden filter on every getter', () => {
  const ids = ['a', 'b'];

  it.each([
    ['countries', () => lookupRepository.getCountries({ ids })],
    ['destinations', () => lookupRepository.getDestinations({ ids })],
    ['resorts', () => lookupRepository.getResorts({ ids })],
    ['accommodations', () => lookupRepository.getAccommodations({ ids })],
    ['board basis', () => lookupRepository.getBoardBasis({ ids })],
    ['room types', () => lookupRepository.getRoomTypes({ ids })],
    ['package types', () => lookupRepository.getPackageTypes({ ids })],
  ])('%s: selects by id only', async (_name, run) => {
    await run();
    const { sql, params } = text();
    expect(sql).toContain(' in ($1, $2)');
    expect(sql).not.toContain('is_active');
    expect(params).toEqual(ids);
  });
});
