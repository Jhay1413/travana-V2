import { describe, expect, it } from 'vitest';
import {
  hotelsValidator, importValidator, placesValidator, resortHotelsValidator, searchValidator, typesValidator, usageValidator,
} from './travel-data.validator';

const ID = '5b0f6c1e-8f3a-4c1e-9d55-0a1f2b3c4d5e';

describe('travel-data validators', () => {
  it('places needs a country uuid', () => {
    expect(placesValidator.safeParse({ query: { countryId: ID } }).success).toBe(true);
    expect(placesValidator.safeParse({ query: {} }).success).toBe(false);
    expect(placesValidator.safeParse({ query: { countryId: 'x' } }).success).toBe(false);
  });

  it('hotel paging coerces query strings and caps the page size', () => {
    const ok = hotelsValidator.safeParse({ query: { filter: 'no_stars', page: '2', pageSize: '50', search: 'sol' } });
    expect(ok.success).toBe(true);
    for (const filter of ['missing', 'five', 'unused']) {
      expect(hotelsValidator.safeParse({ query: { filter } }).success).toBe(true);
    }
    expect(hotelsValidator.safeParse({ query: { filter: 'bogus' } }).success).toBe(false);
    expect(hotelsValidator.safeParse({ query: { pageSize: '101' } }).success).toBe(false);
    expect(hotelsValidator.safeParse({ query: { page: '0' } }).success).toBe(false);
    expect(resortHotelsValidator.safeParse({ params: { id: 'x' }, query: {} }).success).toBe(false);
  });

  it('search needs two letters', () => {
    expect(searchValidator.safeParse({ query: { q: 'a' } }).success).toBe(false);
    expect(searchValidator.safeParse({ query: { q: 'sol' } }).success).toBe(true);
  });

  it('only known type kinds and usage levels are accepted', () => {
    expect(typesValidator.safeParse({ params: { kind: 'room-types' } }).success).toBe(true);
    expect(typesValidator.safeParse({ params: { kind: 'tags' } }).success).toBe(false);
    expect(usageValidator.safeParse({ params: { level: 'hotel', id: ID } }).success).toBe(true);
    expect(usageValidator.safeParse({ params: { level: 'airport', id: ID } }).success).toBe(false);
  });

  it('import needs csv text and an explicit commit flag, nothing else', () => {
    expect(importValidator.safeParse({ body: { csv: 'country\nSpain', commit: false } }).success).toBe(true);
    expect(importValidator.safeParse({ body: { csv: 'country\nSpain' } }).success).toBe(false);
    expect(importValidator.safeParse({ body: { csv: '', commit: true } }).success).toBe(false);
    expect(importValidator.safeParse({ body: { csv: 'x', commit: true, extra: 1 } }).success).toBe(false);
  });
});
