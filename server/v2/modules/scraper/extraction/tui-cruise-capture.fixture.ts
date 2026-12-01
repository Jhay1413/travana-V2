// A TUI / Marella fly-cruise capture trimmed to what the cruise-identity tests need.
// The page title carries the line, the ship name exists ONLY in the hidden text (deepText), and the visible
// page has plenty of near-misses for a "ship" keyword: a tab strip, "sun-worshippers", a "Ships" menu.

export const TUI_CRUISE_URL =
  'https://retailagents.tui.co.uk/retail/cruise/bookitineraries/Canarian-Flavours-Atlantic-Islands-101844-101848?shipCode=150013&cruiseDuration=14&duration=8-14&noOfAdults=2&when=01-01-2027&sailingDate=01Jan27';
export const TUI_CRUISE_TITLE = 'Marella Cruises | New Name, Same Friendly Welcome';
export const TUI_CRUISE_HEADINGS = ['Canarian Flavours followed by Atlantic Islands', 'Your itinerary', 'Your flights', 'Cabins'];

export const TUI_CRUISE_VISIBLE = [
  'HOLIDAYS', 'CRUISES', 'FLIGHTS', 'Edit Search', '', '£', '1905.00', 'pp', '',
  'Total price £3810.00', 'Incl. mandatory fees & taxes', '',
  'Cabin & Board', 'Canarian Flavours followed by', 'Atlantic Islands',
  "What's Included", 'Newcastle - Tenerife South', '1 x outside cabin', 'All Inclusive Cruise',
  'ItineraryShipOnboard Experience', 'YOUR ITINERARY', 'DAY 1', 'Santa Cruz de Tenerife, Tenerife',
  'Golden dunes drenched in year-round sunshine. Rugged mountains hiding pretty villages. Nature has been kind to Gran Canaria so little surprise it lures sun-worshippers back year after year.',
  'On a Marella Cruise',
].join('\n');

export const TUI_CRUISE_DEEP = [
  'CRUISES', 'Go to Marella Cruises homepage', 'SHIPS', 'CRUISE SHIPS',
  'Total price £3810.00', 'Cabin & Board', 'Canarian Flavours followed by', 'Atlantic Islands',
  'Itinerary', 'Ship', 'Onboard Experience', 'Your itinerary', 'DAY 1', 'Santa Cruz de Tenerife, Tenerife',
  'Golden dunes drenched in year-round sunshine. It lures sun-worshippers back year after year.',
  'Your flights', 'Return flights from Tenerife South',
  'out', 'Fri 1 Jan 2027', '14:45', 'Newcastle', 'NCL', 'Direct', '19:30', 'Tenerife South', 'TFS', 'Ryanair',
  'rtn', 'Fri 15 Jan 2027', '20:05', 'Tenerife South', 'TFS', 'Direct', '00:40', '+', '1', 'Day', 'Newcastle', 'NCL', 'Ryanair',
  'Marella Discovery 2',
  'The adults-only Marella Discovery 2 comes with plenty of top-notch facilities, including two pools, nine restaurants and a spa.',
  'Decks', ':', '11',
].join('\n');
