import type { TravelCsvColumn, TravelImportResult, TravelImportRowResult, TravelPlaceLevel } from '@shared/travel-data/travel-data.contract';
import type { ExistingPlaces, ImportPlan, ImportRef } from './travel-import.types';

export type CsvRecord = Partial<Record<TravelCsvColumn, string>>;

/** Case, spacing and surrounding blanks do not make a different place. */
export const normaliseName = (s: string | undefined): string => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

const refKey = (ref: ImportRef): string => ('id' in ref ? ref.id : `new:${ref.key}`);

/**
 * The same limits as the settings validators (country / destination / resort / accommodation), so an imported row
 * can be edited later without the editor's PATCH failing validation.
 */
export const MAX_LENGTH: Partial<Record<TravelCsvColumn, number>> = {
  country: 200,
  country_code: 10,
  currency: 10,
  destination: 200,
  destination_type: 100,
  resort: 200,
  hotel: 200,
};

/** The export puts a leading ' in front of a cell that starts with = + - @ (tab, CR); undo that on the way back in. */
export function unquoteFormula(text: string): string {
  return /^'[=+\-@\t\r]/.test(text) ? text.slice(1) : text;
}

function wholeNumber(raw: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= min && n <= max ? n : null;
}

/**
 * Works out what a CSV would add. Pure: it only reads the catalogue snapshot it is given.
 * Imports ADD new places and hotels and nothing else: a name that already exists (in any case) is left exactly as it
 * is, so a row never edits a place and nothing is ever deleted. Rows are applied in order, so a place a
 * previous row adds counts as existing for the rows after it.
 */
export function planImport(records: CsvRecord[], existing: ExistingPlaces): { plan: ImportPlan; rows: TravelImportRowResult[] } {
  const plan: ImportPlan = { countries: [], destinations: [], resorts: [], hotels: [] };
  const rows: TravelImportRowResult[] = [];

  const countries = new Map<string, ImportRef>();
  for (const c of existing.countries) countries.set(normaliseName(c.name), { id: c.id });
  const destinations = new Map<string, ImportRef>();
  for (const d of existing.destinations) destinations.set(`${d.parentId ?? ''}|${normaliseName(d.name)}`, { id: d.id });
  const resorts = new Map<string, ImportRef>();
  for (const r of existing.resorts) resorts.set(`${r.parentId ?? ''}|${normaliseName(r.name)}`, { id: r.id });
  const hotels = new Set<string>();
  for (const h of existing.hotels) hotels.add(`${h.parentId ?? ''}|${normaliseName(h.name)}`);

  let seq = 0;
  const nextKey = (prefix: string) => `${prefix}${++seq}`;

  records.forEach((rec, index) => {
    const line = index + 2; // the header is line 1
    const value = (col: TravelCsvColumn) => unquoteFormula((rec[col] ?? '').trim()).trim();
    const fail = (message: string) => rows.push({ line, action: 'error', adds: [], message });
    for (const [col, max] of Object.entries(MAX_LENGTH) as [TravelCsvColumn, number][]) {
      if (value(col).length > max) return fail(`${col.replace(/_/g, ' ')} is longer than ${max} characters`);
    }

    const countryName = value('country');
    const destinationName = value('destination');
    const resortName = value('resort');
    const hotelName = value('hotel');
    if (!countryName) return fail('Country is required');
    if (resortName && !destinationName) return fail('A resort needs a destination');
    if (hotelName && !resortName) return fail('A hotel needs a resort');
    let transferMinutes: number | null = null;
    if (value('transfer_minutes')) {
      transferMinutes = wholeNumber(value('transfer_minutes'), 0, 1440);
      if (transferMinutes === null) return fail('Transfer minutes must be a whole number from 0 to 1440');
    }
    let starRating: number | null = null;
    if (value('star_rating')) {
      starRating = wholeNumber(value('star_rating'), 1, 5);
      if (starRating === null) return fail('Star rating must be a whole number from 1 to 5');
    }

    const adds: TravelPlaceLevel[] = [];

    let countryRef = countries.get(normaliseName(countryName));
    if (!countryRef) {
      const key = nextKey('c');
      plan.countries.push({ key, name: countryName, code: value('country_code') || null, currency: value('currency') || null });
      countryRef = { key };
      countries.set(normaliseName(countryName), countryRef);
      adds.push('country');
    }

    let destinationRef: ImportRef | undefined;
    if (destinationName) {
      const dKey = `${refKey(countryRef)}|${normaliseName(destinationName)}`;
      destinationRef = destinations.get(dKey);
      if (!destinationRef) {
        const key = nextKey('d');
        plan.destinations.push({ key, parent: countryRef, name: destinationName, type: value('destination_type') || null });
        destinationRef = { key };
        destinations.set(dKey, destinationRef);
        adds.push('destination');
      }
    }

    let resortRef: ImportRef | undefined;
    if (resortName && destinationRef) {
      const rKey = `${refKey(destinationRef)}|${normaliseName(resortName)}`;
      resortRef = resorts.get(rKey);
      if (!resortRef) {
        const key = nextKey('r');
        plan.resorts.push({ key, parent: destinationRef, name: resortName, transferMinutes });
        resortRef = { key };
        resorts.set(rKey, resortRef);
        adds.push('resort');
      }
    }

    if (hotelName && resortRef) {
      const hKey = `${refKey(resortRef)}|${normaliseName(hotelName)}`;
      if (!hotels.has(hKey)) {
        plan.hotels.push({ parent: resortRef, name: hotelName, starRating });
        hotels.add(hKey);
        adds.push('hotel');
      }
    }

    rows.push({
      line,
      action: adds.length > 0 ? 'add' : 'exists',
      adds,
      message: adds.length > 0 ? null : 'Already in the catalogue, left as it is',
    });
  });

  return { plan, rows };
}

export function summariseImport(rows: TravelImportRowResult[], committed: boolean): TravelImportResult {
  const added: Record<TravelPlaceLevel, number> = { country: 0, destination: 0, resort: 0, hotel: 0 };
  for (const r of rows) for (const level of r.adds) added[level] += 1;
  return {
    committed,
    rows,
    summary: {
      rows: rows.length,
      errors: rows.filter((r) => r.action === 'error').length,
      exists: rows.filter((r) => r.action === 'exists').length,
      added,
    },
  };
}
