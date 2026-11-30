import type { Issue } from './extraction.validate';

// Which AI-filled values a set of NEW validation issues is blamed on. PURE.
//
// A pair blames its AI-filled members even when the issue names another field:
//  - prices: PRICE_PARTY_MISMATCH / PRICE_BELOW_PER_PERSON blame sales_price and price_per_person.
//  - itinerary + nights: NIGHTS_ITINERARY_MISMATCH is reported on no_of_nights but is the itinerary
//    and the nights disagreeing; the itinerary goes first, because nights usually came from the
//    page's own rule.
//  - NIGHTS_SOURCE_CONFLICT compares the TITLE, the page text, quote_title and cruise_title only,
//    so it can only be caused by an AI-filled cruise_title (or by cruise_line, which owns the
//    cruise block back-fill) - never by the itinerary or the nights.
const PRICE_PAIR_CODES = new Set(['PRICE_PARTY_MISMATCH', 'PRICE_BELOW_PER_PERSON']);
const NIGHTS_ITINERARY_CODE = 'NIGHTS_ITINERARY_MISMATCH';
const NIGHTS_SOURCE_CODE = 'NIGHTS_SOURCE_CONFLICT';

export function blamedNames(fresh: readonly Issue[], names: readonly string[]): Set<string> {
  const filled = new Set(names);
  const blamed = new Set<string>();
  for (const issue of fresh) {
    if (PRICE_PAIR_CODES.has(issue.code)) {
      for (const n of ['sales_price', 'price_per_person']) if (filled.has(n)) blamed.add(n);
    } else if (issue.code === NIGHTS_ITINERARY_CODE) {
      if (filled.has('itinerary')) blamed.add('itinerary');
      else if (filled.has('no_of_nights')) blamed.add('no_of_nights');
    } else if (issue.code === NIGHTS_SOURCE_CODE) {
      if (filled.has('cruise_title')) blamed.add('cruise_title');
      else if (filled.has('cruise_line')) blamed.add('cruise_line');
    } else if (issue.field) {
      const name = issue.field === 'cruise_date' ? 'travel_date' : issue.field;
      if (filled.has(name)) blamed.add(name);
    }
  }
  return blamed;
}
