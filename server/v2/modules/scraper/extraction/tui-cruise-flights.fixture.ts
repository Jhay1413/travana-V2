// TUI / Marella fly-cruise page (retailagents.tui.co.uk/retail/cruise/...), trimmed to
// the flights block plus a little trailing page text. Fri 1 Jan 2027 Newcastle ->
// Tenerife South, returning Fri 15 Jan 2027 and landing after midnight.
//
// The leg labels are LOWER case ("out" / "rtn") on their own line, and the return
// arrival carries a "+1 Day" marker. The visible text has a blank line between every
// value; deepText / flightsText print the same cards with no blank lines and split the
// marker over three lines ("+", "1", "Day").

const TRAILING_NOISE = [
  'Marella Discovery 2',
  'The adults-only Marella Discovery 2 comes with plenty of top-notch facilities, including two pools, nine restaurants and a spa.',
  'Special assistance',
  'THIS IS AN ADULTS ONLY ITINERARY AND ALL TIPS AND CHARGES ARE INCLUDED. Our Assisted Travel number is 0800 145 6920.',
];

// document.body.innerText: blank line between values, "+1 Day" on one line.
export const TUI_CRUISE_FLIGHTS_TEXT = [
  'Your flights', 'Return flights from Tenerife South',
  'out', 'Fri 1 Jan 2027', '', '14:45', '', 'Newcastle', 'NCL', 'Direct', '', '19:30', '', 'Tenerife South', 'TFS', '', 'Ryanair', '',
  'rtn', 'Fri 15 Jan 2027', '', '20:05', '', 'Tenerife South', 'TFS', 'Direct', '', '00:40', '', '+1 Day', 'Newcastle', 'NCL', '', 'Ryanair', '',
  ...TRAILING_NOISE,
].join('\n');

// deepText / flightsText: one value per line, marker split across lines.
export const TUI_CRUISE_FLIGHTS_DEEP = [
  'Your flights', 'Return flights from Tenerife South',
  'out', 'Fri 1 Jan 2027', '14:45', 'Newcastle', 'NCL', 'Direct', '19:30', 'Tenerife South', 'TFS', 'Ryanair',
  'rtn', 'Fri 15 Jan 2027', '20:05', 'Tenerife South', 'TFS', 'Direct', '00:40', '+', '1', 'Day', 'Newcastle', 'NCL', 'Ryanair',
  ...TRAILING_NOISE,
].join('\n');

// A fly-cruise page's own price/title lines, so a whole capture can be imported.
export const TUI_CRUISE_PAGE_HEAD = ['£', '1905.00', 'pp', '', 'Total price £3810.00', 'Incl. mandatory fees & taxes', ''].join('\n');

// What both layouts must yield, as compact "type dep->arr depT/arrT" strings.
export const TUI_CRUISE_EXPECTED_LEGS = [
  'outbound NCL->TFS 2027-01-01T14:45/2027-01-01T19:30',
  'return TFS->NCL 2027-01-15T20:05/2027-01-16T00:40',
];

// A cruise-only page: no flights block at all.
export const TUI_CRUISE_ONLY_TEXT = [
  'Total price £2400.00', 'Cabin & Board', 'Canarian Flavours followed by', 'Atlantic Islands',
  'Special assistance', 'Our Assisted Travel number is 0800 145 6920. Please check out our guide before you travel.',
  'Return to top', 'Out', 'In port: 08:00 - 18:00',
].join('\n');
