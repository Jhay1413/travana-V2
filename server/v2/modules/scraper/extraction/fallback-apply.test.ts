import { describe, expect, it } from 'vitest';
import type { ScrapedQuoteJson } from '../../easyjet/easyjet.types';
import { applyFallbackFields, revertFallbackFields, snapshotItinerary } from './fallback-apply';
import type { FallbackPlan } from './fallback-plan';

const cruisePlan: FallbackPlan = { packageType: 'cruise', fields: ['travel_date', 'cruise_line', 'ship_name'], itinerary: false };
const holidayPlan: FallbackPlan = { packageType: 'package-holiday', fields: ['sales_price', 'accommodation'], itinerary: false };

const holidayQuote = (): ScrapedQuoteJson => ({ travel_date: '', check_in_date_time: '', sales_price: 0, accommodation: '', flights: [] }) as unknown as ScrapedQuoteJson;

describe('applyFallbackFields', () => {
  it('writes only planned fields that verified, and lists them', () => {
    const q = holidayQuote();
    const app = applyFallbackFields(q, { sales_price: 1200, accommodation: 'Hotel Sol', resort: 'Alcudia' }, holidayPlan);
    expect(q.sales_price).toBe(1200);
    expect(q.accommodation).toBe('Hotel Sol');
    expect((q as unknown as Record<string, unknown>).resort).toBeUndefined();
    expect(app.names).toEqual(['sales_price', 'accommodation']);
  });

  it('materialises the cruise block (client detects it by cruise_line + ship_name keys) and mirrors the date', () => {
    const q = holidayQuote();
    const app = applyFallbackFields(q, { travel_date: '2028-05-12', cruise_line: 'Cunard' }, cruisePlan);
    expect(q).toMatchObject({ cruise_line: 'Cunard', ship_name: '', cruise_date: '2028-05-12', travel_date: '2028-05-12', check_in_date_time: '2028-05-12', embarkation: '', debarkation: '' });
    expect(app.names).toEqual(['travel_date', 'cruise_date', 'cruise_line']);
  });

  it('does not touch a holiday page cruise keys, and leaves a non-empty check-in date alone', () => {
    const q = { ...holidayQuote(), check_in_date_time: '2028-06-01' } as ScrapedQuoteJson;
    applyFallbackFields(q, { travel_date: '2028-05-12' }, { ...holidayPlan, fields: ['travel_date'] });
    expect(q.travel_date).toBe('2028-05-12');
    expect(q.check_in_date_time).toBe('2028-06-01');
    expect('cruise_date' in q).toBe(false);
  });
});

describe('revertFallbackFields', () => {
  it('restores the original values and removes keys that did not exist', () => {
    const q = holidayQuote();
    const app = applyFallbackFields(q, { travel_date: '2028-05-12', cruise_line: 'Cunard' }, cruisePlan);
    revertFallbackFields(q, app, new Set(['cruise_line']));
    expect('cruise_line' in q).toBe(false);
    expect('ship_name' in q).toBe(false); // block keys materialised for the line go with it
    expect(q.travel_date).toBe('2028-05-12'); // untouched owner
    expect(app.names).toEqual(['travel_date', 'cruise_date']);
  });

  it('reverting travel_date also takes back cruise_date and check_in_date_time', () => {
    const q = { ...holidayQuote(), cruise_line: 'Cunard', ship_name: 'QM2' } as ScrapedQuoteJson;
    const app = applyFallbackFields(q, { travel_date: '2028-05-12' }, cruisePlan);
    expect(q.cruise_date).toBe('2028-05-12');
    revertFallbackFields(q, app, new Set(['travel_date']));
    expect(q.travel_date).toBe('');
    expect(q.check_in_date_time).toBe('');
    expect(q.cruise_date).toBeUndefined();
    expect(app.names).toEqual([]);
  });

  it('restores the itinerary and debarkation that the itinerary helper rewrote', () => {
    const q = { ...holidayQuote(), cruise_line: 'Cunard', ship_name: 'QM2', debarkation: 'Dover', itinerary: [{ day: 1, description: 'Dover' }] } as ScrapedQuoteJson;
    const app = applyFallbackFields(q, {}, cruisePlan);
    snapshotItinerary(q, app);
    q.itinerary = [{ day: 1, description: 'Oslo' }];
    q.debarkation = 'Oslo';
    revertFallbackFields(q, app, new Set(['itinerary']));
    expect(q.itinerary).toEqual([{ day: 1, description: 'Dover' }]);
    expect(q.debarkation).toBe('Dover');
  });
});

describe('applyFallbackFields: no AI value, no change', () => {
  it('leaves a cruise quote deep-equal to what it was when nothing verified', () => {
    const q = { ...holidayQuote(), cruise_line: 'Cunard', ship_name: 'QM2', quote_title: 'A title', travel_date: '2028-05-12' } as ScrapedQuoteJson;
    const before = structuredClone(q);
    const app = applyFallbackFields(q, {}, cruisePlan);
    expect(q).toEqual(before);
    expect(app.names).toEqual([]);
  });

  it('does not back-fill cruise_title / cruise_date when only some other field was written', () => {
    const q = { ...holidayQuote(), cruise_line: 'Cunard', ship_name: '', quote_title: 'A title', travel_date: '2028-05-12' } as ScrapedQuoteJson;
    applyFallbackFields(q, { ship_name: 'Queen Mary 2' }, cruisePlan);
    expect((q as unknown as Record<string, unknown>).cruise_title).toBeUndefined();
    expect((q as unknown as Record<string, unknown>).cruise_date).toBeUndefined();
  });

  it('back-fills the block when this call wrote cruise_line', () => {
    const q = { ...holidayQuote(), quote_title: 'A title', travel_date: '2028-05-12' } as ScrapedQuoteJson;
    applyFallbackFields(q, { cruise_line: 'Cunard' }, cruisePlan);
    expect(q).toMatchObject({ cruise_line: 'Cunard', ship_name: '', cruise_title: 'A title', cruise_date: '2028-05-12' });
  });
});
