// Invented test deals (no personal data): a fly-cruise with an itinerary and a pre-cruise hotel, and a Hoseasons-style hot tub break.
export const CRUISE_DEAL: Record<string, unknown> = {
  deal_type: "Cruise Package",
  source: { supplier: "Cruise Holidays Direct", capture_url: "https://example.com/cruise/1" },
  destination: { country: "Spain", destination: "Western Mediterranean" },
  trip: { departure_date: "2027-06-12", nights: 7, adults: 2, children: 0, board: "Full Board" },
  price: { currency: "GBP", total: 1899 },
  notes: "Fly-cruise, SALE £200",
  highlights: ["Return flights included", "Pre-cruise night in Southampton"],
  images: { hotel_photos: ["https://example.com/ship.jpg"] },
  flights: {
    outbound: { flight_number: "BA123", date: "2027-06-12", from: "Manchester (MAN)", to: "Barcelona (BCN)", departs: "07:30", arrives: "10:45" },
    inbound: { flight_number: "BA124", date: "2027-06-19", from: "Barcelona (BCN)", to: "Manchester (MAN)", departs: "18:00", arrives: "19:30" },
  },
  cruise: {
    cruise_line: "Sample Cruises",
    ship_name: "Sample Serenade",
    title: "Western Med Escape",
    cabin_type: "Balcony",
    embarkation_port: "Barcelona",
    disembarkation_port: "Barcelona",
    itinerary: [
      { day: 1, date: "2027-06-12", port: "Barcelona", arrive: null, depart: "17:00" },
      { day: 2, date: "2027-06-13", port: null, arrive: null, depart: null },
      { day: 3, date: "2027-06-14", port: "Marseille", arrive: "08:00", depart: "18:00" },
    ],
    pre_cruise_hotel: { name: "Harbour View Hotel", nights: 1 },
    post_cruise_hotel: { name: "Missing Post Hotel", nights: 2 },
  },
};

export const HOT_TUB_DEAL: Record<string, unknown> = {
  deal_type: "Hot Tub Break",
  source: { supplier: "Hoseasons", capture_url: "https://example.com/lodge/1" },
  destination: { destination: "Yorkshire" },
  trip: { departure_date: "2027-03-05", nights: 3, adults: 2, children: 0, board: "Self Catering" },
  price: { currency: "GBP", total: 450 },
  highlights: ["Private hot tub"],
  images: { hotel_photos: ["https://example.com/lodge.jpg"] },
  flights: { outbound: { from: "Leeds (LBA)" } },
  lodge: { park_name: "Snainton Lodges", lodge_name: "Lumiere VIP", lodge_code: "LP27928", bedrooms: 2, sleeps: 4, pets_allowed: true, hot_tub: true },
};
