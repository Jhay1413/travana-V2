import { describe, expect, it } from 'vitest';
import type { ScrapedQuoteJson } from '../../easyjet/easyjet.types';
import type { ExtractionSpec } from './extraction.types';
import type { Issue, ValidationResult } from './extraction.validate';
import { planAiFallback } from './fallback-plan';

const holiday = (over: Partial<ScrapedQuoteJson> = {}): ScrapedQuoteJson =>
  ({
    travel_date: '2027-05-12', no_of_nights: 7, sales_price: 1200, price_per_person: 600, accommodation: 'Hotel Sol', board_basis: 'Half Board',
    room_type: 'Double', country: 'Spain', destination: 'Mallorca', resort: 'Alcudia', adults: 2, children: 0, infants: 0, tour_operator: 'Acme', flights: [],
    ...over,
  }) as unknown as ScrapedQuoteJson;
const cruise = (over: Partial<ScrapedQuoteJson> = {}): ScrapedQuoteJson =>
  holiday({ cruise_line: 'Cunard', ship_name: 'Queen Mary 2', cruise_date: '2027-05-12', cruise_title: 'Fjords', embarkation: 'Southampton', debarkation: 'Southampton', cabin_type: 'Balcony', ...over });

const spec = (over: Partial<ExtractionSpec> = {}): ExtractionSpec => ({ version: 1, fields: {}, ...over });
const issue = (code: string, field?: string, level: Issue['level'] = 'warn'): Issue => ({ code, level, field, message: code });
const result = (...issues: Issue[]): ValidationResult => ({ level: issues.length ? 'warn' : 'ok', issues });

describe('planAiFallback', () => {
  it('plans nothing for a clean quote', () => {
    expect(planAiFallback(holiday(), result(), spec())).toEqual({ packageType: 'package-holiday', fields: [], itinerary: false });
  });

  it('PRICE_ZERO targets sales_price, and price_per_person only when it is 0 too', () => {
    const q = holiday({ sales_price: 0, price_per_person: 0 });
    expect(planAiFallback(q, result(issue('PRICE_ZERO', 'sales_price', 'error')), spec()).fields).toEqual(['sales_price', 'price_per_person']);
    const q2 = holiday({ sales_price: 0, price_per_person: 600 });
    expect(planAiFallback(q2, result(issue('PRICE_ZERO', 'sales_price', 'error')), spec()).fields).toEqual(['sales_price']);
  });

  it.each(['DATE_NOT_ISO', 'DATE_OUT_OF_RANGE'])('%s targets travel_date', (code) => {
    const q = holiday({ travel_date: 'soon' });
    expect(planAiFallback(q, result(issue(code, 'travel_date', 'error')), spec()).fields).toEqual(['travel_date']);
  });

  it('PICKED_FIELD_MISSED targets an in-scope empty field', () => {
    const q = holiday({ board_basis: '' });
    const s = spec({ fields: { board_basis: { origin: 'picked' } } });
    expect(planAiFallback(q, result(issue('PICKED_FIELD_MISSED', 'board_basis')), s).fields).toEqual(['board_basis']);
  });

  it('PICKED_FIELD_MISSED for an out-of-scope field targets nothing', () => {
    expect(planAiFallback(holiday(), result(issue('PICKED_FIELD_MISSED', 'flights_section')), spec()).fields).toEqual([]);
    expect(planAiFallback(holiday(), result(issue('PICKED_FIELD_MISSED', 'ship_name')), spec()).fields).toEqual([]); // holiday scope
  });

  it('FIELD_LOOKS_LIKE_PROSE targets identity fields in scope, not quote_title or flights', () => {
    const q = holiday({ accommodation: 'Enjoy our best activities' });
    const r = result(issue('FIELD_LOOKS_LIKE_PROSE', 'accommodation'), issue('FIELD_LOOKS_LIKE_PROSE', 'quote_title'), issue('FIELD_LOOKS_LIKE_PROSE', 'flights[0].arrival_airport_name'));
    expect(planAiFallback(q, r, spec()).fields).toEqual(['accommodation']);
    const c = cruise({ ship_name: 'Thrilling onboard activities' });
    expect(planAiFallback(c, result(issue('FIELD_LOOKS_LIKE_PROSE', 'ship_name')), spec()).fields).toEqual(['ship_name']);
  });

  it('SPEC_COVERAGE_LOW targets every in-scope field that resolved empty', () => {
    const q = holiday({ board_basis: '', room_type: '', resort: '' });
    expect(planAiFallback(q, result(issue('SPEC_COVERAGE_LOW')), spec()).fields).toEqual(['board_basis', 'room_type', 'resort']);
  });

  it('a required field that is empty is targeted without any issue naming it', () => {
    expect(planAiFallback(holiday({ accommodation: '', no_of_nights: 0 }), result(), spec()).fields).toEqual(['no_of_nights', 'accommodation']);
    expect(planAiFallback(cruise({ ship_name: '' }), result(), spec()).fields).toEqual(['ship_name']);
  });

  it('holiday and cruise use different field sets', () => {
    const q = holiday({ board_basis: '', room_type: '', cruise_title: '' });
    const covered = result(issue('SPEC_COVERAGE_LOW'));
    expect(planAiFallback(q, covered, spec()).fields).toEqual(['board_basis', 'room_type']);
    const c = cruise({ cabin_type: '', embarkation: '', board_basis: '', room_type: '' });
    expect(planAiFallback(c, covered, spec()).fields).toEqual(['cabin_type', 'embarkation']);
  });

  it('resolves the package type: spec, then input, then quote shape', () => {
    expect(planAiFallback(holiday(), result(), spec({ packageType: 'cruise' })).packageType).toBe('cruise');
    expect(planAiFallback(holiday(), result(), spec(), 'cruise').packageType).toBe('cruise');
    expect(planAiFallback(holiday(), result(), spec({ packageType: 'package-holiday' }), 'cruise').packageType).toBe('package-holiday');
    expect(planAiFallback(cruise(), result(), spec()).packageType).toBe('cruise');
    expect(planAiFallback(holiday(), result(), spec()).packageType).toBe('package-holiday');
  });

  it('a lodge gets an empty plan', () => {
    const q = holiday({ sales_price: 0 });
    expect(planAiFallback(q, result(issue('PRICE_ZERO', 'sales_price', 'error')), spec({ packageType: 'lodge' }))).toEqual({ packageType: 'lodge', fields: [], itinerary: false });
  });

  it('CAPTURE_INCOMPLETE gets an empty plan even when other triggers fire', () => {
    const q = holiday({ sales_price: 0 });
    const plan = planAiFallback(q, result(issue('CAPTURE_INCOMPLETE', undefined, 'error'), issue('PRICE_ZERO', 'sales_price', 'error')), spec());
    expect(plan.fields).toEqual([]);
    expect(plan.itinerary).toBe(false);
  });

  it('WAIT_PATTERN_STALE (a warning) does not switch the plan off', () => {
    const q = holiday({ sales_price: 0 });
    const plan = planAiFallback(q, result(issue('WAIT_PATTERN_STALE'), issue('PRICE_ZERO', 'sales_price', 'error')), spec());
    expect(plan.fields).toContain('sales_price');
  });

  it('never targets a non-empty picked value', () => {
    const q = holiday({ accommodation: 'Enjoy our best activities' });
    const s = spec({ fields: { accommodation: { origin: 'picked' } } });
    expect(planAiFallback(q, result(issue('FIELD_LOOKS_LIKE_PROSE', 'accommodation')), s).fields).toEqual([]);
    const badDate = holiday({ travel_date: '2020-01-01' });
    const sd = spec({ fields: { travel_date: { origin: 'picked' } } });
    expect(planAiFallback(badDate, result(issue('DATE_OUT_OF_RANGE', 'travel_date', 'error')), sd).fields).toEqual([]);
  });

  it('still targets a picked field that resolved empty', () => {
    const q = holiday({ accommodation: '' });
    const s = spec({ fields: { accommodation: { origin: 'picked' } } });
    expect(planAiFallback(q, result(issue('PICKED_FIELD_MISSED', 'accommodation')), s).fields).toEqual(['accommodation']);
  });

  it('price mismatch codes never target a non-empty price', () => {
    const r = result(issue('PRICE_PARTY_MISMATCH', 'sales_price', 'error'), issue('PRICE_BELOW_PER_PERSON', 'price_per_person', 'error'));
    expect(planAiFallback(holiday(), r, spec()).fields).toEqual([]);
    // even when another trigger fires, a non-empty price is left alone
    const mixed = result(issue('SPEC_COVERAGE_LOW'), issue('PRICE_PARTY_MISMATCH', 'sales_price', 'error'));
    expect(planAiFallback(holiday({ board_basis: '' }), mixed, spec()).fields).toEqual(['board_basis']);
  });

  it('never targets adults, children, infants, tour_operator or flights', () => {
    const q = holiday({ adults: 0, children: 0, infants: 0, tour_operator: '' });
    const plan = planAiFallback(q, result(issue('SPEC_COVERAGE_LOW')), spec());
    for (const f of ['adults', 'children', 'infants', 'tour_operator', 'flights']) expect(plan.fields).not.toContain(f);
  });

  it('plans the itinerary when it is missing and the spec has no picked section', () => {
    const r = result(issue('CRUISE_ITINERARY_MISSING', 'itinerary'));
    expect(planAiFallback(cruise(), r, spec()).itinerary).toBe(true);
    const picked = spec({ itinerarySection: { startLabel: 'Itinerary', origin: 'picked', pickedAt: '2026-10-01T00:00:00.000Z' } });
    expect(planAiFallback(cruise(), r, picked).itinerary).toBe(false);
    expect(planAiFallback(holiday(), r, spec()).itinerary).toBe(false); // not a cruise
  });
});

describe('planAiFallback: review regressions', () => {
  it.each([
    ['lodge_type', { lodge_type: 'Woodland' }],
    ['lodge_code', { lodge_code: 'ABC123' }],
    ['lodge_park_name', { lodge_park_name: 'Forest Park' }],
    ['cottage_id', { cottage_id: 'c1' }],
    ['hot_tub', { hot_tub: true }],
  ])('an inferred lodge (%s on the quote, no declared type) gets an empty plan', (_n, over) => {
    const q = holiday({ sales_price: 0, ...over } as Partial<ScrapedQuoteJson>);
    expect(planAiFallback(q, result(issue('PRICE_ZERO', 'sales_price', 'error')), spec())).toEqual({ packageType: 'lodge', fields: [], itinerary: false });
  });

  it('a declared package type still beats lodge signals', () => {
    const q = holiday({ sales_price: 0, lodge_code: 'ABC' } as Partial<ScrapedQuoteJson>);
    expect(planAiFallback(q, result(issue('PRICE_ZERO', 'sales_price', 'error')), spec({ packageType: 'package-holiday' })).fields).toContain('sales_price');
  });

  describe('an undeclared holiday that looks like a cruise gets no holiday name fields', () => {
    const empty = holiday({ accommodation: '', board_basis: '', room_type: '', resort: '', sales_price: 0 });
    const r = result(issue('PRICE_ZERO', 'sales_price', 'error'), issue('SPEC_COVERAGE_LOW'));

    it.each([
      ['title', { title: 'Mediterranean Cruise from Southampton' }],
      ['url', { url: 'https://x.test/cruises/qm2' }],
      ['headings', { headings: ['Your voyage'] }],
    ])('signal in the %s', (_n, signals) => {
      const fields = planAiFallback(empty, r, spec(), undefined, signals).fields;
      for (const f of ['accommodation', 'board_basis', 'room_type', 'resort']) expect(fields).not.toContain(f);
      expect(fields).toContain('sales_price'); // price / date / nights are still fine
    });

    it('cruise rules in the spec, or a ship on the quote, count as the signal', () => {
      const s = spec({ fields: { ship_name: { origin: 'generated' } } });
      expect(planAiFallback(empty, r, s).fields).not.toContain('accommodation');
      expect(planAiFallback({ ...empty, ship_name: 'QM2' } as ScrapedQuoteJson, r, spec()).fields).not.toContain('accommodation');
    });

    it('without any cruise signal the holiday name fields are still planned', () => {
      expect(planAiFallback(empty, r, spec(), undefined, { title: 'Hotel Sol', url: 'https://x.test/hotels/1' }).fields).toContain('accommodation');
    });

    it('a DECLARED package-holiday keeps its name fields even with cruise words around', () => {
      expect(planAiFallback(empty, r, spec({ packageType: 'package-holiday' }), undefined, { title: 'Cruise and stay' }).fields).toContain('accommodation');
    });
  });
});

describe('planAiFallback: lodge precedence', () => {
  it('lodge signals beat an INPUT-declared package type (the interpreter ignores the input type)', () => {
    const q = holiday({ sales_price: 0, lodge_code: 'ABC' } as Partial<ScrapedQuoteJson>);
    const plan = planAiFallback(q, result(issue('PRICE_ZERO', 'sales_price', 'error')), spec(), 'package-holiday');
    expect(plan).toEqual({ packageType: 'lodge', fields: [], itinerary: false });
    expect(planAiFallback(q, result(issue('PRICE_ZERO', 'sales_price', 'error')), spec(), 'cruise').packageType).toBe('lodge');
  });

  it('a SPEC-declared type still wins over lodge signals', () => {
    const q = holiday({ sales_price: 0, lodge_code: 'ABC' } as Partial<ScrapedQuoteJson>);
    expect(planAiFallback(q, result(issue('PRICE_ZERO', 'sales_price', 'error')), spec({ packageType: 'package-holiday' }), 'lodge').packageType).toBe('package-holiday');
  });
});

describe('planAiFallback — id-like codes and airports in name fields', () => {
  it('FIELD_LOOKS_LIKE_CODE plans an in-scope name field, like prose does', () => {
    const c = cruise({ ship_name: '150013' });
    expect(planAiFallback(c, result(issue('FIELD_LOOKS_LIKE_CODE', 'ship_name')), spec({ packageType: 'cruise' })).fields).toEqual(['ship_name']);
  });
  it('plans resort / country for a holiday but ignores a cruise-only field there', () => {
    const h = holiday({ resort: 'ZO03' });
    expect(planAiFallback(h, result(issue('FIELD_LOOKS_LIKE_CODE', 'resort'), issue('FIELD_LOOKS_LIKE_CODE', 'ship_name')), spec()).fields).toEqual(['resort']);
  });
  it('never replaces a picked rule\'s value', () => {
    const c = cruise({ ship_name: '150013' });
    const s = spec({ packageType: 'cruise', fields: { ship_name: { from: 'text', regex: 'x', origin: 'picked' } } });
    expect(planAiFallback(c, result(issue('FIELD_LOOKS_LIKE_CODE', 'ship_name')), s).fields).toEqual([]);
  });
  it('CRUISE_PORT_IS_AIRPORT plans the port field', () => {
    const c = cruise({ embarkation: 'Tenerife South' });
    expect(planAiFallback(c, result(issue('CRUISE_PORT_IS_AIRPORT', 'embarkation')), spec({ packageType: 'cruise' })).fields).toEqual(['embarkation']);
  });
});

describe('planAiFallback — derived nights are a trace, not a failure', () => {
  it('NIGHTS_DERIVED_FROM_FLIGHTS never plans no_of_nights', () => {
    expect(planAiFallback(holiday({ no_of_nights: 4 }), result(issue('NIGHTS_DERIVED_FROM_FLIGHTS', 'no_of_nights')), spec()).fields).toEqual([]);
  });
  it('plans cruise_line only on the interpreter fact, not on cruise_line === tour_operator', () => {
    const same = cruise({ cruise_line: 'Celebrity', tour_operator: 'Celebrity' });
    const s = spec({ packageType: 'cruise' });
    expect(planAiFallback(same, result(), s).fields).not.toContain('cruise_line');
    expect(planAiFallback(same, result(), s, undefined, undefined, undefined, undefined, false).fields).not.toContain('cruise_line');
    expect(planAiFallback(same, result(), s, undefined, undefined, undefined, undefined, true).fields).toContain('cruise_line');
  });
});
