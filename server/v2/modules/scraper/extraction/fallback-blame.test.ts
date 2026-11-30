import { describe, expect, it } from 'vitest';
import type { Issue } from './extraction.validate';
import { blamedNames } from './fallback-blame';

const issue = (code: string, field?: string): Issue => ({ code, level: 'warn', field, message: code });

describe('blamedNames', () => {
  it('blames both AI-filled prices for a price-pair issue, whichever field it names', () => {
    expect([...blamedNames([issue('PRICE_BELOW_PER_PERSON', 'sales_price')], ['sales_price', 'price_per_person'])].sort()).toEqual(['price_per_person', 'sales_price']);
  });

  it('NIGHTS_ITINERARY_MISMATCH blames the AI itinerary first, else the AI nights', () => {
    const fresh = [issue('NIGHTS_ITINERARY_MISMATCH', 'no_of_nights')];
    expect([...blamedNames(fresh, ['itinerary', 'no_of_nights'])]).toEqual(['itinerary']);
    expect([...blamedNames(fresh, ['no_of_nights'])]).toEqual(['no_of_nights']);
  });

  it('NIGHTS_SOURCE_CONFLICT blames only cruise_title, else cruise_line - never the itinerary or the nights', () => {
    const fresh = [issue('NIGHTS_SOURCE_CONFLICT', 'no_of_nights')];
    expect([...blamedNames(fresh, ['itinerary', 'no_of_nights', 'cruise_title', 'cruise_line'])]).toEqual(['cruise_title']);
    expect([...blamedNames(fresh, ['itinerary', 'no_of_nights', 'cruise_line'])]).toEqual(['cruise_line']);
    expect([...blamedNames(fresh, ['itinerary', 'no_of_nights'])]).toEqual([]);
  });

  it('any other issue blames the AI-filled field it names (cruise_date is travel_date)', () => {
    expect([...blamedNames([issue('FIELD_LOOKS_LIKE_PROSE', 'ship_name')], ['ship_name', 'sales_price'])]).toEqual(['ship_name']);
    expect([...blamedNames([issue('DATE_OUT_OF_RANGE', 'cruise_date')], ['travel_date'])]).toEqual(['travel_date']);
    expect([...blamedNames([issue('FIELD_LOOKS_LIKE_PROSE', 'ship_name')], ['accommodation'])]).toEqual([]);
  });
});
