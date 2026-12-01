import { describe, expect, it } from 'vitest';
import { dropIdLikeUrlRules, stripGeneratedBackups } from './extraction-ai.service';
import type { ExtractionSpec } from './extraction.types';

const URL = 'https://x.test/cruise/deal?shipCode=150013&cruiseDuration=14';
const TEXT = 'Total price £3810.00\nMarella Discovery 2\nYOUR ITINERARY';
const dom = { title: '', url: URL, text: TEXT };
const base = (fields: ExtractionSpec['fields']): ExtractionSpec => ({
  version: 1, packageType: 'cruise', constants: { cruise_line: 'Marella', tour_operator: 'TUI' }, fields,
});

describe('dropIdLikeUrlRules (generation-time guard)', () => {
  it('drops a url-sourced ship_name rule that yields the shipCode on its own capture', () => {
    const out = dropIdLikeUrlRules(base({ ship_name: { from: 'url', regex: 'shipCode=(\\d+)' }, sales_price: { from: 'text', regex: '£([\\d.]+)' } }), dom);
    expect(out.fields.ship_name).toBeUndefined();
    expect(out.fields.sales_price).toBeDefined();
  });
  it('keeps a text-sourced name rule that reads the printed name', () => {
    const spec = base({ ship_name: { from: 'text', regex: '(Marella Discovery 2)' } });
    expect(dropIdLikeUrlRules(spec, dom)).toBe(spec);
  });
  it('keeps a url-sourced rule whose value is a real name', () => {
    const spec = base({ destination: { from: 'url', regex: 'cruise/(deal)' } });
    expect(dropIdLikeUrlRules(spec, dom)).toBe(spec);
  });
});

describe('stripGeneratedBackups', () => {
  it('removes a backup the model put on a rule and leaves the rest', () => {
    const spec = base({ ship_name: { from: 'text', regex: '(Marella)', backup: { from: 'text', regex: '(X)' } }, sales_price: { from: 'text', regex: '£(\d+)' } });
    const out = stripGeneratedBackups(spec);
    expect(out.fields.ship_name).toEqual({ from: 'text', regex: '(Marella)' });
    expect('backup' in out.fields.ship_name).toBe(false);
    expect(out.fields.sales_price).toEqual({ from: 'text', regex: '£(\d+)' });
  });
  it('returns the same spec when no rule carries a backup', () => {
    const spec = base({ ship_name: { from: 'text', regex: '(Marella)' } });
    expect(stripGeneratedBackups(spec)).toBe(spec);
  });
});

describe('dropIdLikeUrlRules: cabin / room codes are legitimate', () => {
  it('keeps a url-sourced cabin_type like "1A" (shape rule skipped for cabin / room)', () => {
    const spec = base({ cabin_type: { from: 'url', regex: 'cabin=([A-Z0-9]+)' } });
    expect(dropIdLikeUrlRules(spec, { title: '', url: 'https://x.test/c?cabin=1A', text: 'Cabin 1A deluxe' })).toBe(spec);
  });
});

describe('dropIdLikeUrlRules: the same "1A" value IS dropped for a name field (proves the cabin case above is real)', () => {
  it('drops accommodation = 1A read from the url', () => {
    const spec = base({ accommodation: { from: 'url', regex: 'cabin=([A-Z0-9]+)' } });
    const out = dropIdLikeUrlRules(spec, { title: '', url: 'https://x.test/c?cabin=1A', text: 'Cabin 1A deluxe' });
    expect(out.fields.accommodation).toBeUndefined();
  });
});
