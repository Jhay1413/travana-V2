import { describe, expect, it } from 'vitest';
import { verifyFallbackFields } from './fallback-verify';

const NOW = new Date('2026-11-20T10:00:00Z');
const amountOf = (page: string): string => /£[\d,]+(?:\.\d+)?/.exec(page.replace(/\n/g, ' '))?.[0] ?? '';
const num = (evidence: string): number => Number(evidence.replace(/[^\d.]/g, ''));
const sales = (page: string, evidence = amountOf(page)) => verifyFallbackFields({ sales_price: { value: num(evidence), evidence } }, page, NOW);
const person = (page: string, evidence: string) => verifyFallbackFields({ price_per_person: { value: num(evidence), evidence } }, page, NOW);
const data = (path: string, field: 'sales_price' | 'price_per_person' = 'sales_price') =>
  verifyFallbackFields({ [field]: { value: 600, evidence: '£600' } }, { segments: ['£600'], segmentPaths: [path] }, NOW);

describe('money context: unclipped same-line text', () => {
  it('a long label chain cannot push "Was" / "Deposit" out of view', () => {
    expect(sales('Was your grand total holiday price for 2 adults: £1,500').fields).toEqual({});
    expect(sales('Deposit taken from your grand total holiday price for 2 adults: £50').fields).toEqual({});
  });

  it('the same chain without the veto word still verifies', () => {
    expect(sales('Total holiday price for 2 adults: £1,500').fields.sales_price).toBe(1500);
  });

  it('a pathologically long line before the amount is rejected, not guessed', () => {
    const page = `${'x '.repeat(300)}Total £2,400`;
    expect(sales(page, '£2,400').fields).toEqual({});
  });
});

describe('money context: "N adults" is a weak total label only at the start of its own line', () => {
  it.each(['Room 2\n2 adults £50', 'Extras\n- 2 adults £50', 'Insurance\n2 adults £60', 'Cabin A\n2 adults £450', 'Room 1: 2 adults £50', 'Cabin upgrade 2 adults £120', 'Per night 2 adults £85', '2 adults\n£1,200', '2 adults £599pp', '2 adults from £1,198', '2 adults £85 per night'])(
    'rejects %j',
    (page) => {
      expect(sales(page).fields).toEqual({});
    },
  );
  it.each(['Price for 2 adults £1,200', 'Total for 2 adults £2,400'])('still accepts %j', (page) => {
    expect(sales(page).fields.sales_price).toBe(num(amountOf(page)));
  });
});

const firstAmount = (page: string): string => '£' + (/£([\d,]+)/.exec(page)?.[1] ?? '');

describe('money context: bare "price" label', () => {
  it.each(['Price: £999', 'Price £999', 'Price\n£999', 'Your price £999', 'Final price £999', "Today's price £999", 'Our price £999', 'Price for 2 adults £1,200', 'Price including flights £999'])('accepts %j', (page) => {
    expect(sales(page).fields.sales_price).toBe(num(amountOf(page)));
  });
  it.each([
    'Price per person: £1,200', 'Price from £599', 'Price per night £85', 'Was price £1,500', 'Price £599pp', 'Deposit price £50', 'Flights\nPrice\n£400',
    'Room price £85', 'Upgrade price £50', 'Child price £800', 'Adult price £1,200', 'Sale price £1,500', 'Price\n£999\nper person', 'Price £999 | £1,998 total',
  ])('rejects %j as a total', (page) => {
    expect(sales(page, firstAmount(page)).fields).toEqual({});
  });
  it('"Price £999 | £1,998 total": the explicitly labelled total is the one accepted', () => {
    expect(sales('Price £999 | £1,998 total', '£1,998').fields.sales_price).toBe(1998);
  });
  it('"Price\n£999\nper person" is per person only', () => {
    expect(person('Price\n£999\nper person', '£999').fields.price_per_person).toBe(999);
  });
});

describe('money context: "now" label', () => {
  it.each(['Now £1,200', 'Now only £1,200', 'Now: £1,200', 'Now\n£1,200'])('accepts %j', (page) => {
    expect(sales(page).fields.sales_price).toBe(1200);
  });
  it('was / now pairs: the was-price is rejected, the now-price accepted', () => {
    expect(sales('Was £1,500 Now £1,200', '£1,500').fields).toEqual({});
    expect(sales('Was £1,500 Now £1,200', '£1,200').fields.sales_price).toBe(1200);
    expect(sales('Was\n£1,500\nNow\n£1,200', '£1,500').fields).toEqual({});
    expect(sales('Was\n£1,500\nNow\n£1,200', '£1,200').fields.sales_price).toBe(1200);
    expect(sales('Total £1,800 Now £1,500', '£1,800').fields).toEqual({});
    expect(sales('Total price\n£1,800\nNow\n£1,500', '£1,800').fields).toEqual({});
    expect(sales('Total price\n£1,800\nNow\n£1,500', '£1,500').fields.sales_price).toBe(1500);
  });
  it.each(['Now £599pp', 'Now from £599', 'Now £85 per night', 'Pay now £50', 'Book now £50 deposit', 'Pay £50 now', 'Save £200 now', 'Now £50 deposit'])('rejects %j as a total', (page) => {
    expect(sales(page, firstAmount(page)).fields).toEqual({});
  });
  it('"Now £599pp" is per person', () => {
    expect(person('Now £599pp', '£599pp').fields.price_per_person).toBe(599);
  });
});

describe('money context: "N adults" at the start of its own line', () => {
  it.each(['2 adults £1,200', '• 2 adults £1,200', '2 adults: £1,200', '2 adults, 1 child £2,950'])('accepts %j', (page) => {
    expect(sales(page).fields.sales_price).toBe(num(amountOf(page)));
  });
});

describe('money context: weak labels lose to an explicit total nearby', () => {
  it('"2 adults £1,200\nTotal price £2,400": 1200 rejected, 2400 accepted', () => {
    const page = '2 adults £1,200\nTotal price £2,400';
    expect(sales(page, '£1,200').fields).toEqual({});
    expect(sales(page, '£2,400').fields.sales_price).toBe(2400);
  });
  it('"Now £1,200\nTotal to pay £2,400": 1200 rejected, 2400 accepted', () => {
    const page = 'Now £1,200\nTotal to pay £2,400';
    expect(sales(page, '£1,200').fields).toEqual({});
    expect(sales(page, '£2,400').fields.sales_price).toBe(2400);
  });
  it('"Price: £999" with a total two lines down loses; the same total value does not compete', () => {
    expect(sales('Price: £999\nPer night info\nTotal £1,998', '£999').fields).toEqual({});
    expect(sales('Price: £999\nTotal £999', '£999').fields.sales_price).toBe(999);
  });
  it('a strong total ANYWHERE in the segment beats a weak label; one in another segment does not compete', () => {
    expect(sales('Price: £999\na\nb\nc\nd\nTotal £1,998', '£999').fields).toEqual({});
    expect(sales('Price £599\nx\nx\nx\nx\nTotal £1,198', '£599').fields).toEqual({});
    expect(verifyFallbackFields({ sales_price: { value: 999, evidence: '£999' } }, ['Price: £999', 'Total £1,998'], NOW).fields.sales_price).toBe(999);
  });
  it('a superseded or vetoed total does not compete', () => {
    expect(sales('Total £1,800 Now £1,500', '£1,500').fields.sales_price).toBe(1500);
    expect(sales('Price: £999\nTotal deposit £300', '£999').fields.sales_price).toBe(999);
  });
  it('all occurrences must be clean: the same amount as a Price and as a deposit is rejected', () => {
    expect(sales('Price: £999\nDeposit £999', '£999').fields).toEqual({});
  });
});

describe('money context: "including <components>" clauses', () => {
  it.each([
    'Total price including flights £2,400',
    'Total price incl. flights and transfers £2,400',
    'Total (incl. transfers) £2,400',
    'Total price incl. taxes £2,400',
    'Total including taxes and fees £2,400',
    'Price including flights £2,400',
    'Total price with flights £2,400',
    'Total price including flights\n£2,400',
  ])('accepts %j', (page) => {
    expect(sales(page).fields.sales_price).toBe(2400);
  });
  it.each([
    'Total excl. flights £900',
    'Total excluding flights £900',
    'Total price not including flights £1,900',
    'Total price without flights £1,900',
    'Total before taxes £2,100',
    'Total price including deposit £2,400',
    'Total deposit £300',
    'Total (deposit) £50',
    'Total price including discount £2,400',
    'Total price per person including flights £1,200',
    'Total including insurance £60',
    'Total price including insurance £2,460',
    'Price including insurance £60',
    'Total with car hire £60',
    'Price with parking £15',
    'Price (incl. fees) £25',
    'Price incl. taxes £80',
  ])('rejects %j as a total', (page) => {
    expect(sales(page, firstAmount(page)).fields).toEqual({});
  });
  it('"Total price per person including flights £1,200" is per person', () => {
    expect(person('Total price per person including flights £1,200', '£1,200').fields.price_per_person).toBe(1200);
  });
});

describe('money context: component / plan words after the amount', () => {
  it.each([
    'Total: £400 flights',
    'Total cost £60 for insurance',
    'Total price\n£400\nFlights only',
    'Total £900 per month',
    'Total\n£900\nmonthly',
    'Total £90 x 10 instalments',
    'Total £120 extras',
    'Total £80 taxes',
    'Total £50 transfers',
    'Total £300 car hire',
    'Total £25 fees',
    'Total £60 supplement',
    'Total £100 per week',
  ])('rejects %j', (page) => {
    expect(sales(page).fields).toEqual({});
  });
  it('does not veto ordinary words after a real total', () => {
    expect(sales('Total £2,400 (£1,200 per person)', '£2,400').fields.sales_price).toBe(2400);
    expect(sales('£2,400 total price', '£2,400').fields.sales_price).toBe(2400);
  });
});

describe('money context: stacked and alternative prices', () => {
  it('same line: a Now / Was / Sale / Offer lead-in, or no separator text, rejects the earlier amount', () => {
    expect(sales('Total £1,800 Now £1,500', '£1,800').fields).toEqual({});
    expect(sales('Total £1,800 Now £1,500', '£1,500').fields.sales_price).toBe(1500); // "Now" is the new total
    expect(sales('Total £1,800 Sale £1,500', '£1,800').fields).toEqual({});
    expect(sales('Total £1,800 Offer £1,500', '£1,800').fields).toEqual({});
    expect(sales('Total £1,800 £1,500', '£1,800').fields).toEqual({});
    expect(sales('Total £1,800 £1,500', '£1,500').fields).toEqual({});
    expect(sales('Total £1,800 - £1,500', '£1,800').fields).toEqual({});
  });

  it('a line below holding another amount is stacking, unless it carries a per-person marker', () => {
    expect(sales('Total price\n£1,800\nSale price £1,500', '£1,800').fields).toEqual({});
    expect(sales('Total price\n£2,400\n£1,200pp', '£2,400').fields.sales_price).toBe(2400);
    expect(sales('Total price\n£2,400\nper person £1,200', '£2,400').fields.sales_price).toBe(2400);
  });

  it('and the per-person amount on its own marker line is accepted as per-person', () => {
    expect(person('Total price\n£2,400\n£1,200pp', '£1,200pp').fields.price_per_person).toBe(1200);
    expect(person('Total price\n£2,400\nper person £1,200', '£1,200').fields.price_per_person).toBe(1200);
  });

  it('keeps the earlier layouts: label after, separators, per-person brackets', () => {
    expect(sales('£1,200 per person, £2,400 total', '£2,400').fields.sales_price).toBe(2400);
    expect(sales('£1,200pp · Total £2,400', '£2,400').fields.sales_price).toBe(2400);
    expect(sales('Total £2,400 (£1,200 per person)', '£2,400').fields.sales_price).toBe(2400);
    expect(sales('Adult £1,200 Child £800 Total £3,200', '£3,200').fields.sales_price).toBe(3200);
    expect(sales('Total £2,400 Per person £1,200', '£2,400').fields.sales_price).toBe(2400);
  });
});

describe('money context: section totals', () => {
  it.each(['Flights\nTotal\n£400', 'Car hire\nTotal\n£60', 'Extras\nTotal\n£120', 'Insurance\nTotal\n£60', 'Transfers\nTotal\n£50', 'Taxes\nTotal\n£80', 'Fees\nTotal\n£25', 'Room 2\nTotal\n£600', 'Cabin A\nTotal\n£600', 'Upgrade\nTotal\n£300', 'Deposit\nTotal\n£300', 'Payment plan\nTotal\n£300'])(
    'rejects %j',
    (page) => {
      expect(sales(page).fields).toEqual({});
    },
  );
  it.each(['Your holiday\nTotal\n£2,400', 'Price summary\nTotal price\n£2,400'])('still accepts %j', (page) => {
    expect(sales(page).fields.sales_price).toBe(2400);
  });
});

describe('money context: optional label extensions', () => {
  it.each(['Total cost (2 adults)\n£2,400', 'Total cost (2 adults) £2,400', 'Total price incl. taxes £2,400', 'Total price including taxes £2,400'])('accepts %j', (page) => {
    expect(sales(page).fields.sales_price).toBe(2400);
  });
  it.each(['Total price excl. taxes £2,400', 'Total excl. flights £900'])('still rejects %j', (page) => {
    expect(sales(page).fields).toEqual({});
  });
});

describe('money context: apiJson parent vetoes', () => {
  it.each(['carHire.total', 'hotel.total', 'room.total', 'rooms[0].total', 'transfers.total', 'outbound.total', 'upgrade.total', 'monthly.total', 'instalments[0].total'])('rejects %s', (path) => {
    expect(data(path).fields).toEqual({});
  });
  it.each(['total', 'totalPrice', 'price.total', 'pricing.grandTotal', 'booking.totalPrice', 'summary.totalCost'])('accepts %s', (path) => {
    expect(data(path).fields.sales_price).toBe(600);
  });
});

describe('money context: a competing second amount with no label of its own', () => {
  it.each(['Total price £1,800 | £1,500', 'Total price £1,800, £1,500', 'Total price £1,800 (£1,500)', 'Total price £1,800 · £1,500', 'Total price £1,800; £1,500'])('rejects the first amount of %j', (page) => {
    expect(sales(page, '£1,800').fields).toEqual({});
  });
  it.each([
    ['Total £2,400 (£1,200 per person)', '£2,400'],
    ['£1,200pp · Total £2,400', '£2,400'],
    ['Total £2,400, deposit £50', '£2,400'],
    ['Total £2,400 Per person £1,200', '£2,400'],
    ['Adult £1,200 Child £800 Total £3,200', '£3,200'],
  ])('still accepts the total in %j', (page, evidence) => {
    expect(sales(page, evidence).fields.sales_price).toBe(num(evidence));
  });
});

describe('money context: more section headings two lines up', () => {
  it.each([
    'Hotel\n\nTotal\n£800',
    'Hotel\nTotal\n£800',
    'Accommodation\nTotal\n£800',
    'Room 1\nTotal\n£400',
    'Cabin\nTotal\n£400',
    'Excursions\nTotal\n£150',
    'Excursion\nTotal\n£150',
    'Supplements\nTotal\n£60',
    'Supplement\nTotal\n£60',
    'Options\nTotal\n£90',
    'Option\nTotal\n£90',
  ])('rejects %j', (page) => {
    expect(sales(page).fields).toEqual({});
  });
  it.each(['Your holiday\nTotal\n£2,400', 'Price summary\nTotal price\n£2,400'])('still accepts %j', (page) => {
    expect(sales(page).fields.sales_price).toBe(2400);
  });
  it('"(incl. transfers)" is a core component IN the total; insurance alone is not', () => {
    expect(sales('Total (incl. transfers) £2,400').fields.sales_price).toBe(2400);
    expect(sales('Total price including insurance £2,460').fields).toEqual({}); // add-ons alone are not core components
  });
});

describe('money context: apiJson parent allowlist', () => {
  it.each(['excursions.total', 'options[2].total', 'cabin.total', 'supplements.total', 'fare.total', 'carHire.total', 'hotel.total', 'rooms[0].total', 'flights.totalPrice', 'extras.total', 'price.extras.total'])(
    'rejects %s',
    (path) => {
      expect(data(path).fields).toEqual({});
    },
  );
  it.each(['total', 'totalPrice', 'price.total', 'pricing.grandTotal', 'booking.totalPrice', 'summary.totalCost', 'basket.total', 'data.result.deal.total', 'booking.price.total.amount', 'offers[0].total'])(
    'accepts %s',
    (path) => {
      // "offers" is not in the allowlist, so only the last one is expected to be rejected
      const expected = path === 'offers[0].total' ? undefined : 600;
      expect(data(path).fields.sales_price).toBe(expected);
    },
  );
  it('per-person paths: leaf must be a per-person name and every parent allowlisted', () => {
    expect(data('pricing.perPerson', 'price_per_person').fields.price_per_person).toBe(600);
    expect(data('booking.pricePP', 'price_per_person').fields.price_per_person).toBe(600);
    expect(data('perPerson', 'price_per_person').fields.price_per_person).toBe(600);
    for (const path of ['cabin.perPerson', 'options[1].pricePP', 'deposit.perPerson', 'adultCount', 'pricing.price', 'passengers.adult']) {
      expect(data(path, 'price_per_person').fields).toEqual({});
    }
  });
});

describe('money context: hotel / room / cabin / option headings are narrow', () => {
  it.each(['Hotel Sol Playa\nTotal price\n£2,400', 'Room only\nTotal price\n£2,400', 'Accommodation in Tenerife\nTotal\n£2,400', 'Cabin with balcony\nTotal\n£2,400', 'Options available\nTotal price\n£2,400'])(
    'still accepts %j',
    (page) => {
      expect(sales(page).fields.sales_price).toBe(2400);
    },
  );
  it.each(['Hotel\n\nTotal\n£800', 'Hotel costs\nTotal\n£800', 'Room 2\nTotal\n£300', 'Cabin A:\nTotal\n£450', 'Options\nTotal\n£120', 'Accommodation:\nTotal\n£800', 'Room\nTotal\n£300'])(
    'rejects %j',
    (page) => {
      expect(sales(page).fields).toEqual({});
    },
  );
  it('the other headings keep the head-of-line rule', () => {
    expect(sales('Flights to Tenerife\nTotal\n£400').fields).toEqual({});
    expect(sales('Excursions included\nTotal\n£150').fields).toEqual({});
  });
});

describe('money context: ambiguous option lists of weak labels', () => {
  it.each([
    ['Price\n£599\nPrice\n£699', '£599', '£699'],
    ['Price: £999\nPrice: £1,099', '£999', '£1,099'],
    ['2 adults £1,200\n3 adults £1,650', '£1,200', '£1,650'],
    ['Now £1,200\nNow £1,350', '£1,200', '£1,350'],
  ])('rejects both amounts of %j', (page, a, b) => {
    expect(sales(page, a).fields).toEqual({});
    expect(sales(page, b).fields).toEqual({});
  });
  it('the same value twice is fine; a vetoed was-price does not compete', () => {
    expect(sales('Price £999\nPrice £999', '£999').fields.sales_price).toBe(999);
    expect(sales('Was £1,500 Now £1,200', '£1,200').fields.sales_price).toBe(1200);
  });
  it('strong labels are unaffected by weak neighbours', () => {
    expect(sales('Total £2,400\nPrice £1,200', '£2,400').fields.sales_price).toBe(2400);
  });
});

describe('money context: was / now separated by a dash, slash or comma', () => {
  it.each(['Was £1,500 - Now £1,200', 'Was £1,500 – Now £1,200', 'Was £1,500 / Now £1,200', 'Was £1,500, now £1,200'])('%j accepts 1200 and rejects 1500', (page) => {
    expect(sales(page, '£1,200').fields.sales_price).toBe(1200);
    expect(sales(page, '£1,500').fields).toEqual({});
  });
  it.each(['Sub-total £1,000', 'Sub - total £1,000', 'Pre-now £1,000', 'Was your grand total holiday price for 2 adults: £1,500'])('still rejects %j', (page) => {
    expect(sales(page).fields).toEqual({});
  });
});

describe('money context: distant per-person / nightly context rejects weak labels', () => {
  it.each([
    'Price per person\n\n\nPrice £599',
    'Price per person\nHotel Sol Playa\nHalf Board\nPrice £599',
    'Hotel | Board | Price pp\nSol Playa | HB | Price £599',
    'Prices shown are per person\nPrice £599',
    'Deluxe Room\nNightly rate\nPrice\n£85',
    'Price\n£1,200\nNightly',
  ])('rejects %j', (page) => {
    expect(sales(page, firstAmount(page)).fields).toEqual({});
  });
  it('a strong total keeps working next to such a line; a lone Price stays accepted', () => {
    expect(sales('Prices shown are per person\nTotal price £2,400', '£2,400').fields.sales_price).toBe(2400);
    expect(sales('Price\n£85', '£85').fields.sales_price).toBe(85);
    expect(sales('7 nights\nHotel Sol Playa\nPrice £999', '£999').fields.sales_price).toBe(999);
  });
});

describe('money context: N adults inside room / occupancy pickers', () => {
  it.each(['Room 2: Deluxe\n2 adults £150', 'Deluxe Double\n2 adults £150', 'Sea view upgrade\n2 adults £150'])('rejects %j', (page) => {
    expect(sales(page, firstAmount(page)).fields).toEqual({});
  });
  it.each(['2 adults £1,200', '• 2 adults £1,200', 'Hotel Sol Playa\n2 adults £1,200', '7 nights\n2 adults £1,200', '2 adults, 2 children £3,100'])('accepts %j', (page) => {
    expect(sales(page, firstAmount(page)).fields.sales_price).toBe(num(firstAmount(page)));
  });
});

describe('money context: component headings above weak labels', () => {
  it.each(['Flights\nPrice £400', 'Extras\nPrice: £60', 'Car hire\nNow £60', 'Excursion\nNow £45', 'Price\n£45\nExcursion', 'Price £45 for the excursion', 'Price £45 for insurance'])('rejects %j', (page) => {
    expect(sales(page, firstAmount(page)).fields).toEqual({});
  });
  it('"Price for 2 adults" style continuations are fine', () => {
    expect(sales('Price £2,400 for 2 adults', '£2,400').fields.sales_price).toBe(2400);
  });
});

describe('money context: weak labels on one line', () => {
  it('"Our price £1,200 Their price £1,500": both rejected', () => {
    const page = 'Our price £1,200 Their price £1,500';
    expect(sales(page, '£1,200').fields).toEqual({});
    expect(sales(page, '£1,500').fields).toEqual({});
  });
  it('"Price £45 for 1 adult" is per person, not a total', () => {
    expect(sales('Price £45 for 1 adult', '£45').fields).toEqual({});
    expect(person('Price £45 for 1 adult', '£45').fields.price_per_person).toBe(45);
  });
});

describe('money context: markers attributed to another amount do not veto a weak label', () => {
  it.each(['Price £1,198\nper person £599', 'Price: £2,400\n£1,200pp', 'Now £2,400\n(£1,200 per person)', '2 adults £2,400\n£1,200 each'])('accepts the total of %j', (page) => {
    expect(sales(page, firstAmount(page)).fields.sales_price).toBe(num(firstAmount(page)));
  });
  it('a marker line under another amount-only line is that amount\'s', () => {
    expect(sales('Price £2,400\n£1,200\nper person', '£2,400').fields.sales_price).toBe(2400);
  });
  it.each(['Price\n£599\nper person', 'Price per person\n\n\nPrice £599', 'Prices shown are per person\nPrice £599', 'Price\n£1,200\nNightly'])('still rejects %j', (page) => {
    expect(sales(page, firstAmount(page)).fields).toEqual({});
  });
  it.each(['Price £2,400 for your holiday', 'Price £2,400 for the holiday', 'Price £2,400 for your package', 'Price £2,400 in total'])('accepts %j', (page) => {
    expect(sales(page, '£2,400').fields.sales_price).toBe(2400);
  });
});

describe('money context: only a marker glued to another amount is exempt', () => {
  it.each(['Prices are per person\n£50\nPrice £599', 'Nightly rate shown\n£12\nPrice £85', 'Prices are per person £10 off\nPrice £599', 'All prices are per person\nPrice £599', 'Rates shown per night £85\nPrice £170', 'Price based on 2 adults per person\nPrice £599'])(
    'rejects the Price amount of %j',
    (page) => {
      const amount = '£' + (/Price\s£?([\d,]+)\s*$/.exec(page)?.[1] ?? '');
      expect(sales(page, amount).fields).toEqual({});
    },
  );
  it.each(['Price £1,198\nper person £599', 'Price: £2,400\n£1,200pp', 'Now £2,400\n(£1,200 per person)', '2 adults £2,400\n£1,200 each', 'Price £2,400\n£1,200\nper person'])('still accepts the total of %j', (page) => {
    expect(sales(page, firstAmount(page)).fields.sales_price).toBe(num(firstAmount(page)));
  });
});
