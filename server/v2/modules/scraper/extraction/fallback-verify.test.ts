import { describe, expect, it } from 'vitest';
import { PERSON_MARKERS, TOTAL_LABELS, verifyFallbackFields, type RawFallbackFields } from './fallback-verify';

const NOW = new Date('2026-11-20T10:00:00Z');
const verify = (raw: RawFallbackFields, slice: string) => verifyFallbackFields(raw, slice, NOW);
const reasons = (raw: RawFallbackFields, slice: string) => verify(raw, slice).rejected.map((r) => `${r.field}:${r.reason}`);

describe('verifyFallbackFields: evidence', () => {
  it('drops a field whose evidence is missing or not in the slice, ignores null', () => {
    const slice = 'Total price £1,200';
    expect(reasons({ sales_price: { value: 1200, evidence: '' } }, slice)).toEqual(['sales_price:no_evidence']);
    expect(reasons({ sales_price: { value: 1200, evidence: 'Total £1,200' } }, slice)).toEqual(['sales_price:evidence_not_in_slice']);
    expect(verify({ sales_price: null }, slice)).toEqual({ fields: {}, rejected: [] });
  });

  it('matches evidence case-insensitively across collapsed whitespace', () => {
    const r = verify({ sales_price: { value: 1200, evidence: 'total   PRICE\n£1,200' } }, 'Total price\n   £1,200');
    expect(r.fields.sales_price).toBe(1200);
  });
});

describe('verifyFallbackFields: money', () => {
  const ok = (evidence: string, slice: string, value: number) => verify({ sales_price: { value, evidence } }, slice);

  it('accepts a stated total within a cent and rounds to pence', () => {
    expect(ok('Total £1,234.50', 'Package Total £1,234.50 for 2 adults', 1234.5).fields.sales_price).toBe(1234.5);
    expect(ok('£999', 'Total price: £999', 999).fields.sales_price).toBe(999);
  });

  it('rejects a value that differs from the evidence amount', () => {
    expect(reasons({ sales_price: { value: 1300, evidence: '£1,200' } }, 'Total £1,200')).toEqual(['sales_price:money_mismatch']);
  });

  it('rejects evidence without a money token or with several amounts', () => {
    expect(reasons({ sales_price: { value: 1200, evidence: 'Total 1,200' } }, 'Total 1,200')).toEqual(['sales_price:money_no_token']);
    expect(reasons({ sales_price: { value: 1200, evidence: '£1,200 to £1,500' } }, '£1,200 to £1,500')).toEqual(['sales_price:money_mismatch']);
  });

  it('enforces 0 < value < 500,000', () => {
    expect(reasons({ sales_price: { value: 0, evidence: '£0' } }, 'Total £0')).toEqual(['sales_price:money_mismatch']);
    expect(reasons({ sales_price: { value: 600_000, evidence: '£600,000' } }, 'Total £600,000')).toEqual(['sales_price:money_range']);
  });

  it.each(['Deposit', 'Was', 'You save', 'Saving', 'Discount', 'Reduced from', 'Balance', 'Price per night'])('rejects a price preceded by "%s"', (prefix) => {
    expect(reasons({ sales_price: { value: 250, evidence: '£250' } }, `Intro\n${prefix} £250`)).toEqual(['sales_price:money_context']);
  });

  it('rejects when the evidence itself carries the deposit wording', () => {
    expect(reasons({ sales_price: { value: 250, evidence: 'Deposit £250' } }, 'Deposit £250')).toEqual(['sales_price:money_context']);
  });

  it('rejects when ANY occurrence of the amount is a deposit', () => {
    expect(reasons({ sales_price: { value: 250, evidence: '£250' } }, 'Total £250 ... Deposit £250')).toEqual(['sales_price:money_context']);
  });

  it('reads per-person prices the same way', () => {
    expect(verify({ price_per_person: { value: 600, evidence: '£600pp' } }, '£600pp per room').fields.price_per_person).toBe(600);
  });
});

describe('verifyFallbackFields: dates', () => {
  const date = (value: string, evidence: string, slice: string) => verify({ travel_date: { value, evidence } }, slice);

  it('"12 Mar 2027" verifies 2027-03-12 and not 2027-12-03', () => {
    expect(date('2027-03-12', '12 Mar 2027', 'Departs 12 Mar 2027').fields.travel_date).toBe('2027-03-12');
    expect(date('2027-12-03', '12 Mar 2027', 'Departs 12 Mar 2027').rejected[0].reason).toBe('date_not_stated');
  });

  it('reads UK order: "03/12/2027" is 3 December', () => {
    expect(date('2027-12-03', '03/12/2027', 'Date 03/12/2027').fields.travel_date).toBe('2027-12-03');
    expect(date('2027-03-12', '03/12/2027', 'Date 03/12/2027').rejected[0].reason).toBe('date_not_stated');
  });

  it('rejects a non-ISO or impossible value', () => {
    expect(date('12/03/2027', '12 Mar 2027', '12 Mar 2027').rejected[0].reason).toBe('date_not_iso');
    expect(date('2027-02-30', '30 Feb 2027', '30 Feb 2027').rejected[0].reason).toBe('date_not_iso');
  });

  it('rejects a value whose year conflicts with a year printed in the evidence', () => {
    expect(date('2028-03-12', '12 Mar 2027', 'Departs 12 Mar 2027').rejected[0].reason).toBe('date_not_stated');
  });

  it('rejects a yearless evidence when the slice prints a different year right after it', () => {
    expect(date('2027-03-12', '12 Mar', 'Departs 12 Mar 2028').rejected[0].reason).toBe('date_year_conflict');
    expect(date('2028-03-12', '12 Mar', 'Departs 12 Mar 2028').fields.travel_date).toBe('2028-03-12');
  });

  it('infers the year of a yearless date as the earliest one on/after yesterday', () => {
    // now = 20 Nov 2026: 12 Mar -> 2027, 25 Nov -> 2026, 19 Nov (yesterday) -> 2026, 18 Nov -> 2027
    expect(date('2027-03-12', 'Wed 12 Mar', 'Departs Wed 12 Mar').fields.travel_date).toBe('2027-03-12');
    expect(date('2028-03-12', 'Wed 12 Mar', 'Departs Wed 12 Mar').rejected[0].reason).toBe('date_year_unstated');
    expect(date('2026-11-25', '25 Nov', 'Out 25 Nov').fields.travel_date).toBe('2026-11-25');
    expect(date('2026-11-19', '19 Nov', 'Out 19 Nov').fields.travel_date).toBe('2026-11-19');
    expect(date('2027-11-18', '18 Nov', 'Out 18 Nov').fields.travel_date).toBe('2027-11-18');
    expect(date('2026-11-18', '18 Nov', 'Out 18 Nov').rejected[0].reason).toBe('date_year_unstated');
  });

  it('applies the booking window (yesterday .. +3 years)', () => {
    expect(date('2026-01-05', '5 Jan 2026', 'Out 5 Jan 2026').rejected[0].reason).toBe('date_out_of_range');
    expect(date('2031-01-05', '5 Jan 2031', 'Out 5 Jan 2031').rejected[0].reason).toBe('date_out_of_range');
  });
});

describe('verifyFallbackFields: nights', () => {
  const nights = (value: number, evidence: string) => verify({ no_of_nights: { value, evidence } }, `Stay: ${evidence} in the sun`);

  it('accepts an integer 1-60 stated as nights', () => {
    expect(nights(7, '7 nights').fields.no_of_nights).toBe(7);
    expect(nights(14, '14-night').fields.no_of_nights).toBe(14);
  });

  it('rejects a mismatch, a non-integer and out-of-range counts', () => {
    expect(nights(8, '7 nights').rejected[0].reason).toBe('nights_mismatch');
    expect(nights(7.5, '7 nights').rejected[0].reason).toBe('nights_invalid');
    expect(nights(61, '61 nights').rejected[0].reason).toBe('nights_invalid');
    expect(nights(0, '0 nights').rejected[0].reason).toBe('nights_invalid');
  });
});

describe('verifyFallbackFields: names', () => {
  const name = (field: 'accommodation' | 'ship_name' | 'cruise_line', value: string, evidence: string, slice: string) =>
    verify({ [field]: { value, evidence } }, slice);

  it('accepts a value equal to its evidence', () => {
    expect(name('accommodation', 'Hotel Sol Playa', 'Hotel Sol Playa', 'Your hotel: Hotel Sol Playa, Spain').fields.accommodation).toBe('Hotel Sol Playa');
    expect(name('ship_name', 'queen mary 2', 'Queen Mary 2', 'Ship Queen Mary 2').fields.ship_name).toBe('Queen Mary 2');
  });

  it('rejects a paraphrase', () => {
    expect(name('accommodation', 'Sol Playa Hotel', 'Hotel Sol Playa', 'Hotel Sol Playa').rejected[0].reason).toBe('name_not_exact');
  });

  it('rejects a name inside a longer word and bad lengths', () => {
    expect(name('ship_name', 'Rome', 'Rome', 'Jerome').rejected[0].reason).toBe('evidence_boundary');
    expect(name('ship_name', 'X', 'X', 'Ship X').rejected[0].reason).toBe('name_length');
    const long = 'A'.repeat(81);
    expect(name('ship_name', long, long, `Ship ${long}`).rejected[0].reason).toBe('name_length');
  });

  it('accepts a name whose evidence quotes a longer stretch, using the page\'s own occurrence of the value', () => {
    const page = 'Marella Discovery 2\nThe adults-only Marella Discovery 2 comes with plenty of top-notch facilities, bars and restaurants.';
    const out = name('ship_name', 'Marella Discovery 2', 'Marella Discovery 2\nThe adults-only Marella Discovery 2 comes with plenty of top-notch facilities,', page);
    expect(out.fields.ship_name).toBe('Marella Discovery 2');
    expect(out.rejected).toEqual([]);
  });

  it('still rejects a long-evidence name that is a paraphrase or only inside a longer word', () => {
    const page = 'Jerome is a lovely place with plenty of top-notch facilities';
    expect(name('ship_name', 'Rome', 'Jerome is a lovely place', page).rejected[0].reason).toBe('name_not_exact');
    expect(name('ship_name', 'Marella Discovery', 'Marella Discovery 2 comes with plenty of facilities', 'Marella Discovery 2 comes with plenty of facilities').fields.ship_name).toBe('Marella Discovery');
    expect(name('ship_name', 'Discovery Marella', 'Marella Discovery 2 comes with plenty of facilities', 'Marella Discovery 2 comes with plenty of facilities').rejected[0].reason).toBe('name_not_exact');
  });

  it('rejects prose', () => {
    expect(name('ship_name', 'Thrilling onboard activities', 'Thrilling onboard activities', 'Thrilling onboard activities').rejected[0].reason).toBe('name_prose');
  });

  it('board_basis must be in the existing board vocabulary and is canonicalised', () => {
    expect(verify({ board_basis: { value: 'Half Board', evidence: 'Half Board' } }, 'Board: Half Board').fields.board_basis).toBe('Half Board');
    expect(verify({ board_basis: { value: 'Bed and Breakfast', evidence: 'Bed & Breakfast' } }, 'Bed & Breakfast').fields.board_basis).toBe('Bed and Breakfast');
    expect(verify({ board_basis: { value: 'All Inclusive Plus', evidence: 'All Inclusive Plus' } }, 'All Inclusive Plus').fields.board_basis).toBe('All Inclusive Plus');
    expect(reasons({ board_basis: { value: 'Gourmet', evidence: 'Gourmet' } }, 'Gourmet')).toEqual(['board_basis:board_not_vocab']);
    expect(reasons({ board_basis: { value: 'Full Board', evidence: 'Half Board' } }, 'Half Board')).toEqual(['board_basis:board_not_vocab']);
  });
});

// ─── Review round: wrong values that used to be accepted ─────────────────────
describe('verifyFallbackFields: review regressions', () => {
  const PAGE = [
    'Hotel Sol Playa',
    'Total price £1,200 for 2 adults',
    'From £599pp',
    'Room from £85 per night',
    '£50 deposit today',
    'Departing 12 May 2027',
    '12 nights Half Board Plus',
    'Or 11,200 GBP',
  ].join('\n');
  const SCAFFOLDED = `TEXT EXCERPTS:\n${PAGE}`;

  // [name, raw, expected reason]
  const MUST_REJECT: [string, RawFallbackFields, string][] = [
    ['total "£1" inside £1,200', { sales_price: { value: 1, evidence: '£1' } }, 'evidence_boundary'],
    ['date "2 May 2027" inside 12 May 2027', { travel_date: { value: '2027-05-02', evidence: '2 May 2027' } }, 'evidence_boundary'],
    ['nights "2 nights" inside 12 nights', { no_of_nights: { value: 2, evidence: '2 nights' } }, 'evidence_boundary'],
    ['board "Half Board" inside Half Board Plus', { board_basis: { value: 'Half Board', evidence: 'Half Board' } }, 'board_longer_term'],
    ['per-person price from a per-night rate', { price_per_person: { value: 85, evidence: '£85' } }, 'money_not_per_person'],
    ['a lead-in "From £599pp" as per person', { price_per_person: { value: 599, evidence: '£599pp' } }, 'money_context'],
    ['a pp price as the TOTAL', { sales_price: { value: 599, evidence: '£599pp' } }, 'money_context'],
    ['"1,200 GBP" inside 11,200 GBP', { sales_price: { value: 1200, evidence: '1,200 GBP' } }, 'evidence_boundary'],
    ['prompt scaffolding as a name', { accommodation: { value: 'TEXT EXCERPTS', evidence: 'TEXT EXCERPTS' } }, 'evidence_not_in_slice'],
  ];
  const MUST_PASS: [string, RawFallbackFields, string, string | number][] = [
    ['total', { sales_price: { value: 1200, evidence: '£1,200' } }, 'sales_price', 1200],
    ['date', { travel_date: { value: '2027-05-12', evidence: '12 May 2027' } }, 'travel_date', '2027-05-12'],
    ['nights', { no_of_nights: { value: 12, evidence: '12 nights' } }, 'no_of_nights', 12],
    ['name', { accommodation: { value: 'Hotel Sol Playa', evidence: 'Hotel Sol Playa' } }, 'accommodation', 'Hotel Sol Playa'],
  ];

  describe.each([
    ['one plain string', (): string => PAGE],
    ['page-text segments', (): string[] => PAGE.split('\n')],
  ])('slice as %s', (_label, source) => {
    it.each(MUST_REJECT)('rejects %s', (_n, raw, reason) => {
      const r = verify(raw, source());
      expect(r.fields).toEqual({});
      expect(r.rejected.map((x) => x.reason)).toEqual([reason]);
    });
    it.each(MUST_PASS)('still accepts %s', (_n, raw, field, value) => {
      expect(verify(raw, source()).fields[field as keyof typeof raw]).toBe(value);
    });
  });

  it('a scaffolding label in a labelled string is not evidence when only segments are passed', () => {
    expect(reasons({ accommodation: { value: 'TEXT EXCERPTS', evidence: 'TEXT EXCERPTS' } }, PAGE.split('\n'))).toEqual(['accommodation:evidence_not_in_slice']);
    // ... and as one labelled string the scaffold guard still stops it.
    expect(reasons({ accommodation: { value: 'TEXT EXCERPTS', evidence: 'TEXT EXCERPTS' } }, SCAFFOLDED)).toEqual(['accommodation:name_scaffold']);
  });

  it('never matches evidence across a segment boundary', () => {
    expect(reasons({ sales_price: { value: 500, evidence: 'Total £500' } }, ['Total', '£500'])).toEqual(['sales_price:evidence_not_in_slice']);
  });

  it('a "from" on another line does not kill a legitimate total, but one on the same line does', () => {
    expect(verify({ sales_price: { value: 1200, evidence: '£1,200' } }, 'Prices from the airport\nTotal price £1,200').fields.sales_price).toBe(1200);
    expect(reasons({ sales_price: { value: 1200, evidence: '£1,200' } }, 'Prices from £1,200')).toEqual(['sales_price:money_context']);
  });

  it('a price after the evidence on the same line counts too ("£500 each", "£300 deposit")', () => {
    expect(reasons({ sales_price: { value: 500, evidence: '£500' } }, 'Total £500 each')).toEqual(['sales_price:money_context']);
    expect(reasons({ sales_price: { value: 300, evidence: '£300' } }, 'Pay £300 deposit now')).toEqual(['sales_price:money_context']);
  });

  it('per-person price: marker right after the evidence is enough; none at all is rejected', () => {
    expect(verify({ price_per_person: { value: 599, evidence: '£599' } }, 'Price £599 per person').fields.price_per_person).toBe(599);
    expect(reasons({ price_per_person: { value: 599, evidence: '£599' } }, 'Price £599')).toEqual(['price_per_person:money_not_per_person']);
    expect(reasons({ price_per_person: { value: 99, evidence: '£99pp' } }, '£99pp deposit')).toEqual(['price_per_person:money_context']);
  });

  it('only pounds can be evidence for a price (form currency is GBP)', () => {
    expect(reasons({ sales_price: { value: 1200, evidence: '€1,200' } }, 'Total €1,200')).toEqual(['sales_price:money_currency']);
    expect(reasons({ sales_price: { value: 1200, evidence: '$1,200' } }, 'Total $1,200')).toEqual(['sales_price:money_currency']);
    expect(reasons({ sales_price: { value: 1200, evidence: '1,200 USD' } }, 'Total 1,200 USD')).toEqual(['sales_price:money_currency']);
    expect(reasons({ sales_price: { value: 1200, evidence: '£1,200' } }, 'Total £1,200 ($1,500)')).toEqual(['sales_price:money_currency']);
    expect(verify({ sales_price: { value: 1200, evidence: '1,200 GBP' } }, 'Total 1,200 GBP').fields.sales_price).toBe(1200);
  });

  it('rejects evidence stating more than one date (a second date must not vouch for the first)', () => {
    expect(reasons({ travel_date: { value: '2029-05-12', evidence: '12 May (booked 01/01/29)' } }, '12 May (booked 01/01/29)')).toEqual(['travel_date:date_multiple']);
    expect(reasons({ travel_date: { value: '2027-05-12', evidence: '12 May 2027 - 26 May 2027' } }, '12 May 2027 - 26 May 2027')).toEqual(['travel_date:date_multiple']);
  });

  it('a board term followed by "Plus" is rejected even from a segment', () => {
    expect(reasons({ board_basis: { value: 'All Inclusive', evidence: 'All Inclusive' } }, ['Board: All Inclusive Plus'])).toEqual(['board_basis:board_longer_term']);
    expect(verify({ board_basis: { value: 'All Inclusive Plus', evidence: 'All Inclusive Plus' } }, ['Board: All Inclusive Plus']).fields.board_basis).toBe('All Inclusive Plus');
  });
});

// ─── Money context stops at the neighbouring amount ──────────────────────────
describe('verifyFallbackFields: two amounts on one line', () => {
  const total = (line: string, value: number, evidence: string) => verify({ sales_price: { value, evidence } }, line);
  const person = (line: string, value: number, evidence: string) => verify({ price_per_person: { value, evidence } }, line);

  it.each([
    ['Total £2,400 (£1,200 per person)', 2400, '£2,400', 1200, '£1,200'],
    ['£1,200pp · Total £2,400', 2400, '£2,400', 1200, '£1,200pp'],
    ['£1,200 per person, £2,400 total', 2400, '£2,400', 1200, '£1,200'],
  ])('"%s" verifies the total AND the per-person price', (line, totalValue, totalEv, ppValue, ppEv) => {
    expect(total(line, totalValue, totalEv).fields.sales_price).toBe(totalValue);
    expect(person(line, ppValue, ppEv).fields.price_per_person).toBe(ppValue);
  });

  it('the per-person amount is still not a total, and the total is not a per-person price', () => {
    expect(total('Total £2,400 (£1,200 per person)', 1200, '£1,200').rejected[0].reason).toBe('money_context');
    expect(person('Total £2,400 (£1,200 per person)', 2400, '£2,400').rejected[0].reason).toBe('money_not_per_person');
  });

  it('"From £599pp" is still rejected as a total; "£85 per night" and "£50 deposit today" are rejected for both fields', () => {
    expect(total('From £599pp', 599, '£599pp').rejected[0].reason).toBe('money_context');
    for (const [line, v, ev] of [['Room from £85 per night', 85, '£85'], ['£50 deposit today', 50, '£50']] as const) {
      expect(total(line, v, ev).fields).toEqual({});
      expect(person(line, v, ev).fields).toEqual({});
    }
  });

  it('"Was £1,500 Now £1,200": the was-price is rejected, the "Now" price is accepted', () => {
    expect(total('Was £1,500 Now £1,200', 1500, '£1,500').rejected[0].reason).toBe('money_context');
    expect(total('Was £1,500 Now £1,200', 1200, '£1,200').fields.sales_price).toBe(1200);
  });

  it('a label that belongs to the NEXT amount does not disqualify this one ("Total £2,400 Deposit £50")', () => {
    expect(total('Total £2,400 Deposit £50', 2400, '£2,400').fields.sales_price).toBe(2400);
    expect(total('Total £2,400 Deposit £50', 50, '£50').rejected[0].reason).toBe('money_context');
  });

  it('a foreign amount anywhere near is still caught even though the context is cut at an amount', () => {
    expect(total('Total £1,200 ($1,500)', 1200, '£1,200').rejected[0].reason).toBe('money_currency');
  });
});

// ─── Required positive labels, multi-line context ────────────────────────────
describe('verifyFallbackFields: money needs a label', () => {
  const total = (page: string, value: number, evidence: string) => verify({ sales_price: { value, evidence } }, page);
  const person = (page: string, value: number, evidence: string) => verify({ price_per_person: { value, evidence } }, page);
  const salesReason = (page: string, value: number, evidence: string) => total(page, value, evidence).rejected[0]?.reason;
  const personReason = (page: string, value: number, evidence: string) => person(page, value, evidence).rejected[0]?.reason;

  describe('label and marker on their own lines', () => {
    const PAGE = 'Per person\n£599\nTotal price\n£1,198';
    it('the amount under "Per person" is a per-person price, not the total', () => {
      expect(salesReason(PAGE, 599, '£599')).toBe('money_context');
      expect(person(PAGE, 599, '£599').fields.price_per_person).toBe(599);
    });
    it('the amount under "Total price" is the total, not a per-person price', () => {
      expect(total(PAGE, 1198, '£1,198').fields.sales_price).toBe(1198);
      expect(personReason(PAGE, 1198, '£1,198')).toBe('money_not_per_person');
    });
    it('a deposit / was line above an amount rejects it; the "Total" line above the next amount accepts that one', () => {
      expect(salesReason('Deposit\n£50\nTotal\n£2,400', 50, '£50')).toBe('money_context');
      expect(total('Deposit\n£50\nTotal\n£2,400', 2400, '£2,400').fields.sales_price).toBe(2400);
      expect(salesReason('Was\n£1,500\nNow\n£1,200', 1500, '£1,500')).toBe('money_context');
      expect(total('Was\n£1,500\nNow\n£1,200', 1200, '£1,200').fields.sales_price).toBe(1200);
    });
    it('a marker line BELOW an amount belongs to it: "£1,200\\nper person"', () => {
      expect(salesReason('£1,200\nper person', 1200, '£1,200')).toBe('money_context');
      expect(person('£1,200\nper person', 1200, '£1,200').fields.price_per_person).toBe(1200);
    });
    it('evidence that spans the label line and the amount line carries its label with it', () => {
      expect(total('Total price\n£1,198', 1198, 'Total price £1,198').fields.sales_price).toBe(1198);
    });
  });

  describe('row labels and other amounts that are not the total', () => {
    it('"Adult £1,200 Child £800 Total £3,200": only the total verifies', () => {
      const line = 'Adult £1,200 Child £800 Total £3,200';
      expect(salesReason(line, 1200, '£1,200')).toBe('money_context');
      expect(salesReason(line, 800, '£800')).toBe('money_context');
      expect(total(line, 3200, '£3,200').fields.sales_price).toBe(3200);
    });
    it.each([
      ['Total £1,200 per adult'],
      ['Total £1,200 /person'],
      ['Total £85 a night'],
      ['Pay £50 today to secure'],
      ['Total £1,200 per child'],
      ['Total £1,200 per week'],
      ['Total £1,200 per room'],
      ['Total £1,200 per head'],
    ])('"%s" is not a total', (line) => {
      const amount = /£[\d,]+/.exec(line)?.[0] ?? '';
      expect(total(line, Number(amount.replace(/[£,]/g, '')), amount).fields).toEqual({});
    });
    it('"£1,500 £1,200" with no labels rejects both', () => {
      expect(salesReason('£1,500 £1,200', 1500, '£1,500')).toBe('money_context');
      expect(salesReason('£1,500 £1,200', 1200, '£1,200')).toBe('money_no_total_label');
      expect(personReason('£1,500 £1,200', 1200, '£1,200')).toBe('money_not_per_person');
    });
    it('a bare "Price: £999" is a total; an amount with an unrelated word ("Cost: £999") stays blank', () => {
      expect(total('Price: £999', 999, '£999').fields.sales_price).toBe(999);
      expect(salesReason('Cost: £999', 999, '£999')).toBe('money_no_total_label');
    });
  });

  describe('per-person price', () => {
    it('"Price per person: £1,200" verifies with evidence "£1,200"', () => {
      expect(person('Price per person: £1,200', 1200, '£1,200').fields.price_per_person).toBe(1200);
    });
    it('"Total £2,400 Per person £1,200" verifies both', () => {
      const line = 'Total £2,400 Per person £1,200';
      expect(total(line, 2400, '£2,400').fields.sales_price).toBe(2400);
      expect(person(line, 1200, '£1,200').fields.price_per_person).toBe(1200);
      expect(salesReason(line, 1200, '£1,200')).toBe('money_context');
    });
    it('"Total price per person £1,200" is per-person only', () => {
      expect(salesReason('Total price per person £1,200', 1200, '£1,200')).toBe('money_context');
      expect(person('Total price per person £1,200', 1200, '£1,200').fields.price_per_person).toBe(1200);
    });
    it('rejects "from £599 each" (lead-in) and "Pay £100 each today" (due now)', () => {
      expect(personReason('from £599 each', 599, '£599')).toBe('money_context');
      expect(personReason('Pay £100 each today', 100, '£100')).toBe('money_context');
    });
    it('rejects per-night, deposit, was, discount contexts even with a marker', () => {
      expect(personReason('£85 pp per night', 85, '£85')).toBe('money_context');
      expect(personReason('£99pp deposit', 99, '£99pp')).toBe('money_context');
      expect(personReason('Was £700 pp', 700, '£700')).toBe('money_context');
    });
  });

  describe('TOTAL_LABELS (sales_price needs one)', () => {
    it('lists the explicit labels', () => {
      expect(TOTAL_LABELS.map((l) => l.name)).toEqual([
        'total',
        'package / holiday price or cost',
        'for N people',
        'price',
        'now',
        'N adults',
      ]);
    });
    it.each([
      'Total £100',
      'Total price £100',
      'Total cost £100',
      'Total to pay £100',
      'Grand total £100',
      '£100 total',
      'Package price £100',
      'Holiday price £100',
      'Holiday cost £100',
      'Price for 2 adults £100',
      '£100 for 3 guests',
    ])('"%s" is a labelled total', (line) => {
      expect(total(line, 100, '£100').fields.sales_price).toBe(100);
    });
    it('"N people" counts only directly before the amount', () => {
      expect(salesReason('2 adults travel. Cost £100', 100, '£100')).toBe('money_no_total_label');
    });
  });

  describe('PERSON_MARKERS (price_per_person needs one)', () => {
    it('lists the explicit markers', () => {
      expect(PERSON_MARKERS.map((m) => m.name)).toEqual(['pp', 'p.p.', 'per person', '/person', 'per adult', 'each', 'per head', 'for 1 adult']);
    });
    it.each(['£100pp', '£100 pp', '£100 p.p.', '£100 per person', '£100/person', '£100 per adult', '£100 each', '£100 per head', 'Per person £100'])('"%s" is per-person', (line) => {
      expect(person(line, 100, line === '£100pp' ? '£100pp' : '£100').fields.price_per_person).toBe(100);
    });
  });

  describe('apiJson values: the key path is the context, never the evidence', () => {
    const run = (path: string, value: string, field: 'sales_price' | 'price_per_person', amount: number) =>
      verifyFallbackFields({ [field]: { value: amount, evidence: value } }, { segments: [value], segmentPaths: [path] }, NOW);

    it('a deposit / was value is not a total; an unlabelled one is not either', () => {
      expect(run('deposit.amount', '£50', 'sales_price', 50).rejected[0].reason).toBe('money_context');
      expect(run('price.was', '£1,500', 'sales_price', 1500).rejected[0].reason).toBe('money_context');
      expect(run('booking.amount', '£1,500', 'sales_price', 1500).rejected[0].reason).toBe('money_no_total_label');
    });
    it('a total path verifies; a per-person total path does not', () => {
      expect(run('booking.price.total', '£1,998.00', 'sales_price', 1998).fields.sales_price).toBe(1998);
      expect(run('booking.totalPerPerson', '£600', 'sales_price', 600).rejected[0].reason).toBe('money_context');
    });
    it('a per-person path verifies as per-person; a nightly or deposit one does not', () => {
      expect(run('pricing.perPerson', '£600', 'price_per_person', 600).fields.price_per_person).toBe(600);
      expect(run('pricing.price', '£600', 'price_per_person', 600).rejected[0].reason).toBe('money_not_per_person');
      expect(run('pricing.perPersonPerNight', '£90', 'price_per_person', 90).rejected[0].reason).toBe('money_context');
    });
    it('the key path itself is never evidence', () => {
      const r = verifyFallbackFields({ accommodation: { value: 'booking.price.total', evidence: 'booking.price.total' } }, { segments: ['£1,998.00'], segmentPaths: ['booking.price.total'] }, NOW);
      expect(r.rejected[0].reason).toBe('evidence_not_in_slice');
    });
  });
});

// ─── Strict "total" grammar, stacked layouts, apiJson leaf names ─────────────
describe('verifyFallbackFields: strict total label', () => {
  const amountOf = (page: string): string => /£[\d,]+(?:\.\d+)?/.exec(page.replace(/\n/g, ' '))?.[0] ?? '';
  const sales = (page: string, evidence = amountOf(page)) => verify({ sales_price: { value: Number(evidence.replace(/[£,]/g, '')), evidence } }, page);

  it.each([
    'Total flights £400',
    'Total extras £120',
    'Total taxes £80',
    'Total insurance £60',
    'Total excl. flights £900',
    'Total paid £500',
    'Total paid so far\n£500',
    'Total due today £250',
    'Total outstanding £900',
    'Remaining total £1,950',
    'Monthly total £120',
    'Upgrade total\n£300',
    'Total spent with us £3,000',
    'Sub-total £1,000',
    'Sub total £1,000',
    'Total savings £200',
    'Total discount: £150',
    'Total deposit £300',
    'Total nights 7 £1,200',
  ])('rejects %j as the deal total', (page) => {
    expect(sales(page).fields).toEqual({});
  });

  it.each([
    'Total £2,400',
    'Total: £2,400',
    'Total price £2,400',
    'Total price\n£2,400',
    'Grand total £2,400',
    'Total cost: £2,400',
    'Total to pay £2,400',
    'Total holiday price £2,400',
    'Total for 2 adults £2,400',
    'Total for 2 adults\n£2,400',
    'Total price for 2 adults: £2,400',
    'Your total £2,400',
    'Package price £2,400',
    'Holiday price\n£2,400',
    '£2,400 total',
    '£2,400 in total',
    '£2,400 total price',
    'Total £2,400 (£1,200 per person)',
    '£1,200pp · Total £2,400',
  ])('accepts %j as the deal total', (page) => {
    expect(sales(page, '£2,400').fields.sales_price).toBe(2400);
  });

  it('"Total price\\n£1,198" and "Adult £1,200 Child £800 Total £3,200"', () => {
    expect(sales('Total price\n£1,198').fields.sales_price).toBe(1198);
    expect(sales('Adult £1,200 Child £800 Total £3,200', '£3,200').fields.sales_price).toBe(3200);
  });

  it('a total word that is only part of the label, or after the amount with words in between, does not count', () => {
    expect(sales('£200 total savings', '£200').fields).toEqual({});
    expect(sales('£2,400 total paid', '£2,400').fields).toEqual({});
  });
});

describe('verifyFallbackFields: "N adults" label is own-line only', () => {
  const sales = (page: string, value: number, evidence: string) => verify({ sales_price: { value, evidence } }, page);
  it('rejects a count on the line above, accepts it on the amount\'s own line', () => {
    expect(sales('2 adults\n£50', 50, '£50').fields).toEqual({});
    expect(sales('Room 1: 2 adults\n£50', 50, '£50').fields).toEqual({});
    expect(sales('for 2 adults\n£2,400', 2400, '£2,400').fields).toEqual({});
    expect(sales('2 adults £1,200', 1200, '£1,200').fields.sales_price).toBe(1200); // own line start: now accepted
    expect(sales('• 2 adults £1,200', 1200, '£1,200').fields.sales_price).toBe(1200);
    expect(sales('Total for 2 adults £2,400', 2400, '£2,400').fields.sales_price).toBe(2400);
    for (const line of ['Room 1: 2 adults £50', 'Cabin upgrade 2 adults £120', 'Per night 2 adults £85', 'Cabin A - 2 adults £50', 'Upgrade 2 adults £50']) {
      const evidence = /£[\d,]+/.exec(line)?.[0] ?? '';
      const r = sales(line, Number(evidence.replace(/[£,]/g, '')), evidence);
      expect(r.fields).toEqual({});
      expect(['money_no_total_label', 'money_context']).toContain(r.rejected[0]?.reason);
    }
    expect(sales('Price for 2 adults £1,200', 1200, '£1,200').fields.sales_price).toBe(1200);
  });
  it('but a "Total for N adults" line above is a whole-line total label', () => {
    expect(sales('Total for 2 adults\n£2,400', 2400, '£2,400').fields.sales_price).toBe(2400);
  });
});

describe('verifyFallbackFields: stacked amounts', () => {
  const sales = (page: string, value: number, evidence: string) => verify({ sales_price: { value, evidence } }, page);
  it('a label above credits an amount only when the next line is not another amount / "Now" / "Was"', () => {
    const page = 'Total price\n£1,500\nNow\n£1,200';
    expect(sales(page, 1500, '£1,500').fields).toEqual({});
    expect(sales(page, 1200, '£1,200').fields.sales_price).toBe(1200); // "Now" is the total; the earlier £1,500 is superseded
    const stacked = 'Total price\n£1,200\n£2,400';
    expect(sales(stacked, 1200, '£1,200').fields).toEqual({});
    expect(sales(stacked, 2400, '£2,400').fields).toEqual({});
    expect(sales('Total price\n£1,500\nWas\n£1,800', 1500, '£1,500').fields).toEqual({});
  });
  it('pinned: "Total price / £2,400 / per person / £1,200" accepts the total, rejects the per-person as ambiguous', () => {
    const page = 'Total price\n£2,400\nper person\n£1,200';
    expect(sales(page, 2400, '£2,400').fields.sales_price).toBe(2400);
    const pp = verify({ price_per_person: { value: 1200, evidence: '£1,200' } }, page);
    expect(pp.fields).toEqual({});
    expect(pp.rejected[0].reason).toBe('money_not_per_person');
  });
});

describe('verifyFallbackFields: apiJson key paths (the leaf decides)', () => {
  const run = (path: string, field: 'sales_price' | 'price_per_person', amount = 600) =>
    verifyFallbackFields({ [field]: { value: amount, evidence: '£600' } }, { segments: ['£600'], segmentPaths: [path] }, NOW);

  it.each(['total', 'price.total', 'booking.totalPrice', 'totalCost', 'grandTotal', 'totalAmount', 'packagePrice', 'holidayPrice', 'price.total.amount', 'price.totalPrice.value', 'booking.total.gbp', 'booking.total.formatted'])(
    'accepts %s as the total',
    (path) => {
      expect(run(path, 'sales_price').fields.sales_price).toBe(600);
    },
  );

  it.each([
    'subTotal',
    'totalTax',
    'flights.totalPrice',
    'extras.total',
    'insuranceTotal',
    'totalPaid',
    'amountDue.total',
    'totals.balanceDue',
    'lowestPrice.total',
    'fromPrice.total',
    'totalPassengers',
    'totalNights',
    'totalDeposit',
    'totalDiscount',
    'price.total.was',
    'price.total.perPerson',
    'booking.amount',
    'booking.price',
  ])('rejects %s as the total', (path) => {
    expect(run(path, 'sales_price').fields).toEqual({});
  });

  it('per-person: a per-person path verifies, a count / nightly / deposit path does not', () => {
    expect(run('pricing.perPerson', 'price_per_person').fields.price_per_person).toBe(600);
    expect(run('pricing.pricePP', 'price_per_person').fields.price_per_person).toBe(600);
    for (const path of ['adultCount', 'passengers.adult', 'numberOfAdults', 'adultQty', 'pricing.perPersonPerNight', 'deposit.perPerson', 'pricing.price']) {
      expect(run(path, 'price_per_person').fields).toEqual({});
    }
  });
});
