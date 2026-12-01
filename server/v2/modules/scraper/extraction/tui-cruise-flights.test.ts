import { describe, expect, it } from 'vitest';
import { runExtractionSpec } from './extraction.interpreter';
import type { ExtractionSpec } from './extraction.types';
import type { ScrapedQuoteJson } from '../../easyjet/easyjet.types';
import {
  TUI_CRUISE_EXPECTED_LEGS,
  TUI_CRUISE_FLIGHTS_DEEP,
  TUI_CRUISE_FLIGHTS_TEXT,
  TUI_CRUISE_ONLY_TEXT,
  TUI_CRUISE_PAGE_HEAD,
} from './tui-cruise-flights.fixture';

// TUI/Marella fly-cruise: lower-case "out" / "rtn" leg cards, "+1 Day" arrival.
// The Import Deal bug was that none of the leg parsers read these, so the cruise
// came through with no flights at all.

const URL = 'https://retailagents.tui.co.uk/retail/cruise/bookitineraries/Canarian-Flavours?noOfAdults=2&when=01-01-2027&sailingDate=01Jan27';
const CRUISE_SPEC: ExtractionSpec = { version: 1, packageType: 'cruise', constants: { tour_operator: 'TUI' }, fields: {} };

const run = (ctx: { text: string; flightsText?: string; deepText?: string }): ScrapedQuoteJson =>
  runExtractionSpec(CRUISE_SPEC, { title: 'Marella Cruises', url: URL, ...ctx }, 'x');
const compact = (q: ScrapedQuoteJson): string[] =>
  q.flights.map((f) => `${f.flight_type} ${f.departing_airport}->${f.arrival_airport} ${f.departure_date_time}/${f.arrival_date_time}`);

describe('TUI cruise leg cards (lower-case out / rtn)', () => {
  it('reads both legs from the visible page text', () => {
    expect(compact(run({ text: `${TUI_CRUISE_PAGE_HEAD}\n${TUI_CRUISE_FLIGHTS_TEXT}` }))).toEqual(TUI_CRUISE_EXPECTED_LEGS);
  });

  it('reads both legs from the captured flights text (marker split over three lines)', () => {
    expect(compact(run({ text: TUI_CRUISE_PAGE_HEAD, flightsText: TUI_CRUISE_FLIGHTS_DEEP }))).toEqual(TUI_CRUISE_EXPECTED_LEGS);
  });

  it('keeps the airport names and rolls the +1 Day arrival onto 16 Jan', () => {
    const q = run({ text: TUI_CRUISE_FLIGHTS_TEXT });
    expect(q.flights[0]).toMatchObject({ departing_airport_name: 'Newcastle', arrival_airport_name: 'Tenerife South' });
    expect(q.flights[1]).toMatchObject({ departing_airport_name: 'Tenerife South', arrival_airport_name: 'Newcastle' });
    expect(q.flights[1].arrival_date_time).toBe('2027-01-16T00:40');
    // The outbound lands the same day: only the card carrying the marker rolls.
    expect(q.flights[0].arrival_date_time).toBe('2027-01-01T19:30');
  });

  it('ignores capitals and prose after the block', () => {
    const q = run({ text: `${TUI_CRUISE_FLIGHTS_TEXT}\nAND THE ONE FOR ALL\nPlease check out our guide`, flightsText: TUI_CRUISE_FLIGHTS_DEEP });
    expect(compact(q)).toEqual(TUI_CRUISE_EXPECTED_LEGS);
  });

  it('yields no flights for a cruise-only page, even with "Out" and "Return" in prose', () => {
    const q = run({ text: TUI_CRUISE_ONLY_TEXT });
    expect(q.flights).toEqual([]);
    expect(q.cruise_line).toBe('TUI');
  });

  it('does not treat a lower-case "out" inside a sentence as a leg label', () => {
    const q = run({ text: 'Please check out 14:45 Newcastle NCL 19:30 Tenerife TFS Fri 1 Jan 2027 before you travel' });
    expect(q.flights).toEqual([]);
  });
});
