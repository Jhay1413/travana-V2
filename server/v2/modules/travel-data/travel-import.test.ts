import { describe, expect, it } from 'vitest';
import { normaliseName, planImport, summariseImport, unquoteFormula, type CsvRecord } from './travel-import';
import type { ExistingPlaces } from './travel-import.types';

const existing: ExistingPlaces = {
  countries: [{ id: 'c-es', name: 'Spain' }],
  destinations: [{ id: 'd-ca', parentId: 'c-es', name: 'Costa Blanca' }],
  resorts: [{ id: 'r-be', parentId: 'd-ca', name: 'Benidorm' }],
  hotels: [{ id: 'h-1', parentId: 'r-be', name: 'Hotel Sol' }],
};

const rec = (r: CsvRecord): CsvRecord => r;

describe('planImport', () => {
  it('leaves everything that already exists alone, whatever the case or spacing', () => {
    const { plan, rows } = planImport([rec({ country: ' SPAIN ', destination: 'costa  blanca', resort: 'BENIDORM', hotel: 'hotel sol', star_rating: '5' })], existing);
    expect(rows[0]).toMatchObject({ line: 2, action: 'exists', adds: [] });
    expect(plan).toEqual({ countries: [], destinations: [], resorts: [], hotels: [] });
  });

  it('adds only the missing levels, under the existing parents', () => {
    const { plan, rows } = planImport([rec({ country: 'Spain', destination: 'Costa Blanca', resort: 'Calpe', transfer_minutes: '50', hotel: 'Hotel Mar', star_rating: '4' })], existing);
    expect(rows[0]).toMatchObject({ action: 'add', adds: ['resort', 'hotel'] });
    expect(plan.resorts).toEqual([{ key: 'r1', parent: { id: 'd-ca' }, name: 'Calpe', transferMinutes: 50 }]);
    expect(plan.hotels).toEqual([{ parent: { key: 'r1' }, name: 'Hotel Mar', starRating: 4 }]);
  });

  it('never carries new values onto an existing row (no edits)', () => {
    const { plan } = planImport([rec({ country: 'Spain', country_code: 'XX', currency: 'USD', destination: 'Costa Blanca', destination_type: 'City' })], existing);
    expect(plan.countries).toEqual([]);
    expect(plan.destinations).toEqual([]);
  });

  it('builds a whole new country chain and treats a repeat later in the file as existing', () => {
    const { plan, rows } = planImport(
      [
        rec({ country: 'Portugal', country_code: 'PT', currency: 'EUR', destination: 'Algarve', resort: 'Albufeira', hotel: 'Casa' }),
        rec({ country: 'portugal', destination: 'Algarve', resort: 'Albufeira', hotel: 'Casa' }),
        rec({ country: 'Portugal', destination: 'Algarve', resort: 'Albufeira', hotel: 'Casa Two' }),
      ],
      existing,
    );
    expect(rows.map((r) => r.action)).toEqual(['add', 'exists', 'add']);
    expect(rows[0].adds).toEqual(['country', 'destination', 'resort', 'hotel']);
    expect(plan.countries).toEqual([{ key: 'c1', name: 'Portugal', code: 'PT', currency: 'EUR' }]);
    expect(plan.hotels.map((h) => h.name)).toEqual(['Casa', 'Casa Two']);
  });

  it('rejects rows that cannot be placed, with the line number', () => {
    const { plan, rows } = planImport(
      [
        rec({ destination: 'X' }),
        rec({ country: 'Spain', resort: 'R' }),
        rec({ country: 'Spain', destination: 'D', hotel: 'H' }),
        rec({ country: 'Spain', destination: 'D', resort: 'R', transfer_minutes: 'soon' }),
        rec({ country: 'Spain', destination: 'D', resort: 'R', hotel: 'H', star_rating: '6' }),
      ],
      existing,
    );
    expect(rows.map((r) => r.action)).toEqual(['error', 'error', 'error', 'error', 'error']);
    expect(rows.map((r) => r.line)).toEqual([2, 3, 4, 5, 6]);
    expect(rows[1].message).toMatch(/destination/);
    expect(plan.destinations).toEqual([]);
  });

  it('applies the same length limits as the editors, as row errors', () => {
    const { plan, rows } = planImport(
      [
        rec({ country: 'C'.repeat(201) }),
        rec({ country: 'Chile', country_code: 'ABCDEFGHIJK' }),
        rec({ country: 'Chile', currency: 'ABCDEFGHIJK' }),
        rec({ country: 'Chile', destination: 'D'.repeat(201) }),
        rec({ country: 'Chile', destination: 'D', destination_type: 'T'.repeat(101) }),
        rec({ country: 'Chile', destination: 'D', resort: 'R'.repeat(201) }),
        rec({ country: 'Chile', destination: 'D', resort: 'R', hotel: 'H'.repeat(201) }),
        rec({ country: 'C'.repeat(200), country_code: 'ABCDEFGHIJ', currency: 'ABCDEFGHIJ', hotel: '' }),
      ],
      existing,
    );
    expect(rows.map((r) => r.action)).toEqual(['error', 'error', 'error', 'error', 'error', 'error', 'error', 'add']);
    expect(rows[1].message).toBe('country code is longer than 10 characters');
    expect(plan.countries).toHaveLength(1);
    expect(plan.destinations).toEqual([]);
  });

  it('removes the leading quote the export adds in front of formula-looking cells', () => {
    const { plan } = planImport([rec({ country: 'Spain', destination: 'Costa', resort: 'Calpe', hotel: "'=Sol", star_rating: '3' })], existing);
    expect(plan.hotels[0].name).toBe('=Sol');
    const dashed = planImport([rec({ country: "'-Odd", destination: "'+Plus" })], existing).plan;
    expect(dashed.countries[0].name).toBe('-Odd');
    expect(dashed.destinations[0].name).toBe('+Plus');
  });

  it('keeps a leading quote that is not guarding a formula character', () => {
    expect(unquoteFormula("'Allo")).toBe("'Allo");
    expect(unquoteFormula("'@x")).toBe('@x');
    expect(unquoteFormula("'\tx")).toBe('\tx');
    expect(unquoteFormula('=x')).toBe('=x');
  });

  it('summarises counts', () => {
    const { rows } = planImport([rec({ country: 'Spain' }), rec({ country: 'Italy', destination: 'Rome' }), rec({})], existing);
    const result = summariseImport(rows, false);
    expect(result).toMatchObject({ committed: false, summary: { rows: 3, errors: 1, exists: 1, added: { country: 1, destination: 1, resort: 0, hotel: 0 } } });
  });
});

describe('normaliseName', () => {
  it('lowercases and collapses spaces', () => {
    expect(normaliseName('  Costa   Blanca ')).toBe('costa blanca');
  });
});
