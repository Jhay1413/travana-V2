import { describe, expect, it } from 'vitest';
import type { ScrapedQuoteJson } from '../../easyjet/easyjet.types';
import type { ExtractionSpec } from './extraction.types';
import type { ValidationResult } from './extraction.validate';
import { applyFallbackFields } from './fallback-apply';
import { planAiFallback } from './fallback-plan';

const clean = (over: Partial<ScrapedQuoteJson> = {}): ScrapedQuoteJson =>
  ({
    travel_date: '2027-05-12', no_of_nights: 7, sales_price: 1200, price_per_person: 600, accommodation: 'Hotel Sol', board_basis: 'Half Board',
    room_type: 'Double', country: 'Spain', destination: 'Mallorca', resort: 'Alcudia', adults: 2, children: 0, infants: 0, tour_operator: 'Acme', flights: [],
    ...over,
  }) as unknown as ScrapedQuoteJson;
const ok: ValidationResult = { level: 'ok', issues: [] };
const spec = (over: Partial<ExtractionSpec> = {}): ExtractionSpec => ({ version: 1, fields: {}, ...over });

describe('planAiFallback shadow fields', () => {
  it('adds a filled probation field to the plan as a shadow field even when nothing else is planned', () => {
    const plan = planAiFallback(clean(), ok, spec(), undefined, undefined, ['accommodation']);
    expect(plan.fields).toEqual(['accommodation']);
    expect(plan.shadow).toEqual(['accommodation']);
  });

  it('does not change a plan that has no shadow fields', () => {
    expect(planAiFallback(clean(), ok, spec())).toEqual({ packageType: 'package-holiday', fields: [], itinerary: false });
    expect(planAiFallback(clean(), ok, spec(), undefined, undefined, [])).toEqual({ packageType: 'package-holiday', fields: [], itinerary: false });
  });

  it('shadows a price the rule filled (money is only protected from REPLACEMENT, not from verification)', () => {
    expect(planAiFallback(clean(), ok, spec(), undefined, undefined, ['sales_price']).shadow).toEqual(['sales_price']);
  });

  it('never lists a field twice: a genuinely failed field is planned, not shadowed', () => {
    const plan = planAiFallback(clean({ accommodation: '' }), ok, spec(), undefined, undefined, ['accommodation']);
    expect(plan.fields.filter((f) => f === 'accommodation')).toHaveLength(1);
    expect(plan.shadow).toBeUndefined();
  });

  it('skips an empty field, an out-of-scope field and a picked rule', () => {
    expect(planAiFallback(clean({ resort: '' }), ok, spec(), undefined, undefined, ['resort']).shadow).toBeUndefined();
    expect(planAiFallback(clean(), ok, spec(), undefined, undefined, ['ship_name']).shadow).toBeUndefined(); // holiday scope
    const picked = spec({ fields: { accommodation: { from: 'text', regex: '(x)', origin: 'picked' } } });
    expect(planAiFallback(clean(), ok, picked, undefined, undefined, ['accommodation']).shadow).toBeUndefined();
  });

  it('plans nothing when the capture is incomplete or a lodge, shadow or not', () => {
    const incomplete: ValidationResult = { level: 'warn', issues: [{ code: 'CAPTURE_INCOMPLETE', level: 'warn', message: 'x' }] };
    expect(planAiFallback(clean(), incomplete, spec(), undefined, undefined, ['accommodation']).fields).toEqual([]);
  });
});

describe('applyFallbackFields with shadow fields', () => {
  it('never writes a shadow field, even if a verified value is handed in', () => {
    const quote = clean();
    const plan = planAiFallback(quote, ok, spec(), undefined, undefined, ['accommodation']);
    const app = applyFallbackFields(quote, { accommodation: 'Something Else' }, plan);
    expect(quote.accommodation).toBe('Hotel Sol');
    expect(app.names).toEqual([]);
  });
});
