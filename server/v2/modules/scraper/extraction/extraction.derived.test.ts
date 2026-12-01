import { describe, expect, it } from 'vitest';
import { cleanPortName, cleanTemplateName, deriveNightsFromFlights, isFlightAirportValue, runExtractionSpec, runExtractionSpecDetailed } from './extraction.interpreter';
import type { ExtractionSpec } from './extraction.types';

// ─── Fix 3: nights the page never states ─────────────────────────────────────
describe('deriveNightsFromFlights', () => {
  const out = (departs: string, arrives: string) => ({ flight_type: 'outbound', departure_date_time: departs, arrival_date_time: arrives });
  const back = (departs: string, arrives = '') => ({ flight_type: 'return', departure_date_time: departs, arrival_date_time: arrives });

  it('counts whole days from the outbound arrival to the return departure', () => {
    expect(deriveNightsFromFlights([out('2026-12-27T20:10', '2026-12-27T22:20'), back('2026-12-31T20:20')])).toBe(4);
  });
  it('overnight outbound (departs 14 Jun 23:30, lands 15 Jun 02:00) is left alone, not guessed', () => {
    expect(deriveNightsFromFlights([out('2027-06-14T23:30', '2027-06-15T02:00'), back('2027-06-21T14:00')])).toBe(0);
  });
  it('a return departing after midnight (22 Jun 01:00) is left alone', () => {
    expect(deriveNightsFromFlights([out('2027-06-14T10:00', '2027-06-14T13:00'), back('2027-06-22T01:00')])).toBe(0);
  });
  it('a return departing at exactly 06:00 counts', () => {
    expect(deriveNightsFromFlights([out('2027-06-14T10:00', '2027-06-14T13:00'), back('2027-06-21T06:00')])).toBe(7);
  });
  it('an outbound with no arrival time is not proven same-day, so 0', () => {
    expect(deriveNightsFromFlights([out('2026-12-27T20:10', ''), back('2026-12-31T20:20')])).toBe(0);
  });
  it('is 0 without a return leg, or without an outbound leg', () => {
    expect(deriveNightsFromFlights([out('2026-12-27T20:10', '2026-12-27T22:20')])).toBe(0);
    expect(deriveNightsFromFlights([back('2026-12-31T20:20')])).toBe(0);
  });
  it('is 0 for several legs in one direction (multi-leg itineraries are ambiguous)', () => {
    expect(
      deriveNightsFromFlights([out('2026-12-27T08:00', '2026-12-27T10:00'), out('2026-12-27T12:00', '2026-12-27T14:00'), back('2026-12-31T20:20')]),
    ).toBe(0);
  });
  it('is 0 outside 1..60 nights or for unparseable dates', () => {
    expect(deriveNightsFromFlights([out('2026-12-27T20:10', '2026-12-27T22:20'), back('2026-12-27T23:00')])).toBe(0);
    expect(deriveNightsFromFlights([out('2026-12-27T20:10', '2026-12-27T22:20'), back('2027-03-31T20:20')])).toBe(0);
    expect(deriveNightsFromFlights([out('soon', ''), back('later')])).toBe(0);
  });
});

describe('interpreter: nights from the flights when the page states none', () => {
  // Trimmed from the easyJet capture: no "N nights" wording, a link with no duration, two flight blocks.
  const URL = 'https://www.easyjet.com/en/holidays/trade-portal/netherlands/amsterdam/zaan-hotel?from=27-12-2026&to=31-12-2026&aa=2';
  const TEXT = [
    'Sun 27th Dec 2026', 'EJU7832', '20:10', '22:20', 'London Luton', '(LTN)', 'Amsterdam', '(AMS)',
    'Thu 31st Dec 2026', 'EZY2520', '20:20', '20:30', 'Amsterdam', '(AMS)', 'London Luton', '(LTN)',
    'Selected', '£850 pp',
  ].join('\n');
  const spec: ExtractionSpec = { version: 1, fields: {} };
  const run = (s: ExtractionSpec, text = TEXT) => runExtractionSpec(s, { title: '', url: URL, text }, 'x');

  it('derives 4 nights for the easyJet shape', () => {
    const q = run(spec);
    expect(q.flights?.map((f) => f.flight_type)).toEqual(['outbound', 'return']);
    expect(q.no_of_nights).toBe(4);
  });
  it('never overrides a stated value', () => {
    expect(run({ ...spec, constants: { no_of_nights: 7 } }).no_of_nights).toBe(7);
    expect(run(spec, `${TEXT}\nA 5-night holiday`).no_of_nights).toBe(5);
  });
  it('does not derive for a cruise', () => {
    expect(run({ version: 1, packageType: 'cruise', constants: { cruise_line: 'Marella' }, fields: {} }).no_of_nights).toBe(0);
  });
  it('stays 0 when the return leg is missing', () => {
    const outboundOnly = TEXT.split('\n').slice(0, 8).join('\n');
    expect(run(spec, outboundOnly).no_of_nights).toBe(0);
  });
});

// ─── Fix 4: a cruise port is not an airport ──────────────────────────────────
describe('isFlightAirportValue / cleanPortName', () => {
  const flights = [{ departing_airport: 'NCL', departing_airport_name: 'Newcastle', arrival_airport: 'TFS', arrival_airport_name: 'Tenerife South' }];
  it('matches an airport name case-insensitively and an IATA code', () => {
    expect(isFlightAirportValue('TENERIFE SOUTH', flights)).toBe(true);
    expect(isFlightAirportValue('tfs', flights)).toBe(true);
  });
  it('does not match a port or an empty value', () => {
    expect(isFlightAirportValue('Santa Cruz de Tenerife, Tenerife', flights)).toBe(false);
    expect(isFlightAirportValue('', flights)).toBe(false);
  });
  it('keeps only the port line of an itinerary description', () => {
    expect(cleanPortName('Santa Cruz de Tenerife, Tenerife\n\n Departs')).toBe('Santa Cruz de Tenerife, Tenerife');
    expect(cleanPortName(undefined)).toBe('');
  });
});

describe('interpreter: cruise ports from the flight block', () => {
  const URL = 'https://x.test/cruise/deal?cruiseDuration=14';
  const flightsAndDays = (days: string[]) =>
    [
      'Total price £3810.00', 'Newcastle - Tenerife South', '',
      '1 Jan 2027', 'TOM1', '14:45', '19:30', 'Newcastle', '(NCL)', 'Tenerife South', '(TFS)',
      '15 Jan 2027', 'TOM2', '20:05', '00:40', 'Tenerife South', '(TFS)', 'Newcastle', '(NCL)',
      'YOUR ITINERARY', ...days,
    ].join('\n');
  const DAYS = [
    'DAY 1', '', 'Santa Cruz de Tenerife, Tenerife', '', ' Departs: 23:00',
    'DAY 2', '', 'Las Palmas, Gran Canaria', '', ' Time in port: 08:00 - 22:00',
    'DAY 3', '', 'Funchal, Madeira', '', ' Time in port: 08:00 - 18:00',
    'DAY 4', '', 'Santa Cruz de Tenerife, Tenerife', '', ' Arrive in Port: 07:00',
  ];
  const AIRPORT_RULE = { from: 'text', regex: 'Newcastle - ([^\\n]+)' } as const;
  const spec: ExtractionSpec = {
    version: 1, packageType: 'cruise', constants: { tour_operator: 'TUI', cruise_line: 'Marella' },
    fields: { embarkation: AIRPORT_RULE, debarkation: AIRPORT_RULE },
  };
  const run = (text: string, s: ExtractionSpec = spec) => runExtractionSpec(s, { title: '', url: URL, text }, 'x');

  it('replaces airport values with the clean first / last itinerary ports', () => {
    const q = run(flightsAndDays(DAYS));
    expect(q.flights?.map((f) => f.arrival_airport_name)).toContain('Tenerife South');
    expect(q.embarkation).toBe('Santa Cruz de Tenerife, Tenerife');
    expect(q.debarkation).toBe('Santa Cruz de Tenerife, Tenerife');
  });
  it('keeps the spec value when there is no itinerary (the validator then warns)', () => {
    const q = run(flightsAndDays([]));
    expect(q.itinerary).toBeUndefined();
    expect(q.embarkation).toBe('Tenerife South');
    expect(q.debarkation).toBe('Tenerife South');
  });
  it('leaves a genuine port rule alone', () => {
    const portSpec: ExtractionSpec = { ...spec, fields: { embarkation: { from: 'text', regex: '(Funchal), Madeira' } } };
    expect(run(flightsAndDays(DAYS), portSpec).embarkation).toBe('Funchal');
  });
});

// The generated itineraryRegex swallowed the next day's "DAY" marker, repeating / skipping day numbers
// (13 distinct days for a 15-day sailing -> a false NIGHTS_ITINERARY_MISMATCH). A clean table wins.
describe('interpreter: a malformed regex itinerary yields to the clean day table', () => {
  const TEXT = [
    'Total price £100.00', 'YOUR ITINERARY',
    'DAY 1', '', 'Port One, Spain', '', ' Departs: 23:00',
    'DAY 2', '', 'at sea...',
    'DAY 3', '', 'Port Three, Spain', '', ' Time in port: 08:00',
    'DAY 4', '', 'Port Four, Spain', '', ' Arrive in Port: 07:00',
  ].join('\n');
  const spec: ExtractionSpec = {
    version: 1, packageType: 'cruise', constants: { cruise_line: 'Marella', tour_operator: 'TUI' }, fields: {},
    itineraryRegex: 'DAY\\s*(\\d+)\\s+([\\s\\S]+?)\\s*DAY',
  };
  it('reads days 1-4 once each', () => {
    const q = runExtractionSpec(spec, { title: '', url: 'https://x.test/c', text: TEXT }, 'x');
    expect(q.itinerary?.map((i) => i.day)).toEqual([1, 2, 3, 4]);
    expect(q.itinerary?.[1].description).toBe('at sea...');
  });
});

// ─── Review round: ports, itinerary guard, template clean-up, derived-nights flag ───
describe('interpreter: stray flight-block lines after an airport value', () => {
  const URL = 'https://x.test/cruise/deal?cruiseDuration=14';
  const TEXT = [
    'Total price £3810.00', 'Newcastle - Tenerife South', 'out', 'Fri',
    '1 Jan 2027', 'TOM1', '14:45', '19:30', 'Newcastle', '(NCL)', 'Tenerife South', '(TFS)',
    '15 Jan 2027', 'TOM2', '20:05', '00:40', 'Tenerife South', '(TFS)', 'Newcastle', '(NCL)',
    'YOUR ITINERARY',
    'DAY 1', '', 'Flight to Tenerife', '',
    'DAY 2', '', 'Santa Cruz de Tenerife, Tenerife', '', ' Departs: 23:00',
    'DAY 3', '', 'at sea...',
    'DAY 4', '', 'Funchal, Madeira', '', ' Time in port: 08:00',
    'DAY 5', '', 'Santa Cruz de Tenerife, Tenerife', '', ' Arrive in Port: 07:00',
    'DAY 6', '', 'cruising...',
  ].join('\n');
  const multiline = { from: 'text', regex: '(Tenerife South\nout\nFri)' } as const;
  const spec: ExtractionSpec = {
    version: 1, packageType: 'cruise', constants: { tour_operator: 'TUI', cruise_line: 'Marella' },
    fields: { embarkation: multiline, debarkation: multiline },
  };
  it('normalises to the first line before comparing, then swaps in the first / last row that names a place', () => {
    const q = runExtractionSpec(spec, { title: '', url: URL, text: TEXT }, 'x');
    expect(q.embarkation).toBe('Santa Cruz de Tenerife, Tenerife');
    expect(q.debarkation).toBe('Santa Cruz de Tenerife, Tenerife');
  });
  it('keeps an airport NAME when there is no itinerary (ports share city names) and cleans it to one line', () => {
    const noDays = TEXT.split('\n').slice(0, TEXT.split('\n').indexOf('YOUR ITINERARY')).join('\n');
    const q = runExtractionSpec(spec, { title: '', url: URL, text: noDays }, 'x');
    expect(q.itinerary).toBeUndefined();
    expect(q.embarkation).toBe('Tenerife South');
    expect(q.debarkation).toBe('Tenerife South');
  });
});

describe('interpreter: the regex itinerary is only replaced by a table that is not much shorter', () => {
  // Two calls on one day: the regex rows repeat day 3 and number 7 rows (6 distinct days); the page's own
  // day table only yields 3 rows. Swapping 6 days for 3 would lose most of the sailing.
  const TEXT = [
    'Total price £100.00',
    'DAY 1', 'Port A', '', 'DAY 2', 'Port B', '', 'DAY 3', 'Port C', '',
    'Stop 1: Alpha', 'Stop 2: Bravo', 'Stop 3: Charlie', 'Stop 3: Delta', 'Stop 4: Echo', 'Stop 5: Foxtrot', 'Stop 6: Golf',
  ].join('\n');
  const spec: ExtractionSpec = {
    version: 1, packageType: 'cruise', constants: { cruise_line: 'Marella', tour_operator: 'TUI' }, fields: {},
    itineraryRegex: 'Stop (\\d+): ([^\\n]+)',
  };
  it('keeps the regex itinerary', () => {
    const q = runExtractionSpec(spec, { title: '', url: 'https://x.test/c', text: TEXT }, 'x');
    expect(q.itinerary?.map((i) => i.description)).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf']);
  });
});

describe('interpreter: cabin / room names carry no template text', () => {
  const run = (cabin: string) =>
    runExtractionSpec(
      { version: 1, packageType: 'cruise', constants: { cruise_line: 'Marella', tour_operator: 'TUI', cabin_type: cabin, room_type: cabin }, fields: {} },
      { title: '', url: 'https://x.test/c', text: 'Total price £100.00' },
      'x',
    );
  it('keeps the plausible text before the first placeholder', () => {
    const q = run('outside cabin UA_only 2 UA_typeLeft (other');
    expect(q.cabin_type).toBe('outside cabin');
    expect(q.room_type).toBe('outside cabin');
  });
  it('leaves the value for the validator when nothing usable precedes the placeholder', () => {
    expect(run('UA_only 2').cabin_type).toBe('UA_only 2');
  });
  it('cleanTemplateName leaves clean values alone', () => {
    expect(cleanTemplateName('Balcony Stateroom')).toBe('Balcony Stateroom');
  });
});

describe('interpreter: nightsDerivedFromFlights flag', () => {
  const URL = 'https://www.easyjet.com/x?from=27-12-2026&to=31-12-2026';
  const TEXT = [
    'Sun 27th Dec 2026', 'EJU7832', '20:10', '22:20', 'London Luton', '(LTN)', 'Amsterdam', '(AMS)',
    'Thu 31st Dec 2026', 'EZY2520', '20:20', '20:30', 'Amsterdam', '(AMS)', 'London Luton', '(LTN)', '£850 pp',
  ].join('\n');
  it('is true when nights came from the flights, false when the page stated them', () => {
    const base: ExtractionSpec = { version: 1, fields: {} };
    expect(runExtractionSpecDetailed(base, { title: '', url: URL, text: TEXT }, 'x').nightsDerivedFromFlights).toBe(true);
    expect(runExtractionSpecDetailed(base, { title: '', url: URL, text: `${TEXT}\nA 5-night holiday` }, 'x').nightsDerivedFromFlights).toBe(false);
  });
});
