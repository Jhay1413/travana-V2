import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const execute = vi.hoisted(() => vi.fn());
vi.mock('../../config/database', () => ({ db: { execute } }));

import { travelUsageRepository } from './travel-usage.repository';

const dialect = new PgDialect();
const lastQuery = () => dialect.sqlToQuery(execute.mock.calls[execute.mock.calls.length - 1][0] as SQL);

beforeEach(() => {
  execute.mockReset();
  execute.mockResolvedValue({ rows: [] });
});

describe('placeUsage', () => {
  it('maps counts per place and kind', async () => {
    execute.mockResolvedValue({
      rows: [{ id: 'r1', kind: 'quote', n: 2 }, { id: 'r1', kind: 'enquiry', n: 1 }, { id: 'r2', kind: 'booking', n: 4 }],
    });
    const map = await travelUsageRepository.placeUsage('resort', ['r1', 'r2'], null);
    expect(map.get('r1')).toEqual({ quotes: 2, bookings: 0, enquiries: 1 });
    expect(map.get('r2')).toEqual({ quotes: 0, bookings: 4, enquiries: 0 });
  });

  it('scopes an agency viewer by the transaction agency and leaves platform totals unfiltered', async () => {
    await travelUsageRepository.placeUsage('hotel', ['h1'], 'org-a');
    const scoped = lastQuery();
    expect(scoped.sql).toContain('refs.org_id =');
    expect(scoped.params).toContain('org-a');
    expect(scoped.params).toContain('h1');

    await travelUsageRepository.placeUsage('hotel', ['h1'], null);
    expect(lastQuery().sql).not.toContain('refs.org_id');
  });

  it('counts distinct quotes, bookings and enquiries through hotels and the enquiry place links', async () => {
    await travelUsageRepository.placeUsage('country', null, null);
    const { sql } = lastQuery();
    expect(sql).toContain('count(DISTINCT refs.ref_id)');
    for (const table of ['quote_accomodation', 'booking_accomodation', 'enquiry_accomodation', 'enquiry_resorts', 'enquiry_destination']) {
      expect(sql).toContain(`"${table}"`);
    }
  });

  it('does not query for an empty id list', async () => {
    expect((await travelUsageRepository.placeUsage('hotel', [], null)).size).toBe(0);
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('typeUsage', () => {
  it('matches room types on quotes and bookings by the stored id (the pickers store the uuid) OR by case-insensitive name', async () => {
    await travelUsageRepository.typeUsage('room-types', ['rt1'], null);
    const { sql } = lastQuery();
    for (const col of ['quote_accomodation', 'booking_accomodation']) {
      expect(sql).toContain(`"room_type"."id"::text = trim("${col}"."room_type")`);
      expect(sql).toContain(`lower(trim("room_type"."name")) = lower(trim("${col}"."room_type"))`);
    }
    expect(sql).not.toContain('enquiry');
  });

  it('counts board basis by id across quotes, bookings and enquiries', async () => {
    await travelUsageRepository.typeUsage('board-basis', null, 'org-a');
    const { sql, params } = lastQuery();
    expect(sql).toContain('"enquiry_board_basis"');
    expect(params).toContain('org-a');
  });

  it('counts package types by holiday type on all three records', async () => {
    await travelUsageRepository.typeUsage('package-types', null, null);
    expect(lastQuery().sql).toContain('"holiday_type_id"');
  });
});

describe('directReferences (delete guard)', () => {
  it('counts the referencing link rows directly, with no join through quote / booking / enquiry / transaction', async () => {
    execute.mockResolvedValue({ rows: [{ n: 3 }] });
    expect(await travelUsageRepository.directReferences('hotel', 'h1')).toBe(3);
    const { sql, params } = lastQuery();
    for (const table of ['quote_accomodation', 'booking_accomodation', 'enquiry_accomodation', 'enquiry_resorts', 'enquiry_destination']) {
      expect(sql).toContain(`"${table}"`);
    }
    expect(sql).not.toContain('"transaction"');
    expect(sql).not.toContain('"quote_table"');
    expect(sql).not.toContain('"enquiry_table"');
    expect(sql).toContain('refs.hotel_id =');
    expect(params).toContain('h1');
  });

  it('uses the level column for each place level', async () => {
    for (const [level, col] of [['country', 'refs.country_id'], ['destination', 'refs.destination_id'], ['resort', 'refs.resort_id']] as const) {
      await travelUsageRepository.directReferences(level, 'x');
      expect(lastQuery().sql).toContain(`${col} =`);
    }
  });

  it('board basis reads the three referencing tables straight', async () => {
    await travelUsageRepository.directReferences('board-basis', 'b1');
    const { sql } = lastQuery();
    expect(sql).toContain('"quote_accomodation"."board_basis_id" =');
    expect(sql).toContain('"booking_accomodation"."board_basis_id" =');
    expect(sql).toContain('"enquiry_board_basis"."board_basis_id" =');
    expect(sql).not.toContain('"transaction"');
  });

  it('room types match by id text or name; package types by holiday type', async () => {
    await travelUsageRepository.directReferences('room-types', 'r1');
    expect(lastQuery().sql).toContain('"room_type"."id"::text = trim("quote_accomodation"."room_type")');
    await travelUsageRepository.directReferences('package-types', 'p1');
    const { sql } = lastQuery();
    expect(sql).toContain('"quote_table"."holiday_type_id" =');
    expect(sql).toContain('"enquiry_table"."holiday_type_id" =');
    expect(sql).not.toContain('"transaction"');
  });

  it('is 0 when the query returns no rows', async () => {
    expect(await travelUsageRepository.directReferences('resort', 'x')).toBe(0);
  });
});

describe('hotelTicks and children', () => {
  it('counts hotels per board basis', async () => {
    execute.mockResolvedValue({ rows: [{ id: 'b1', n: 3 }] });
    expect((await travelUsageRepository.hotelTicks('board-basis', null)).get('b1')).toBe(3);
    expect(lastQuery().sql).toContain('"accommodation_board_basis"');
  });

  it('a country reports destinations and airports; a resort reports hotels', async () => {
    execute.mockResolvedValueOnce({ rows: [{ n: 2 }] }).mockResolvedValueOnce({ rows: [{ n: 5 }] });
    expect(await travelUsageRepository.children('country', 'c1')).toEqual({ destinations: 2, airports: 5 });
    execute.mockResolvedValueOnce({ rows: [{ n: 7 }] });
    expect(await travelUsageRepository.children('resort', 'r1')).toEqual({ hotels: 7 });
    expect(await travelUsageRepository.children('hotel', 'h1')).toEqual({});
  });
});
