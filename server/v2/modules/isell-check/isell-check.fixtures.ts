// The two worked examples of the Grok Bot payload spec (isell-booking-check-spec.md, section 4), for tests only.
// Both are real bookings in the spec: tests use them as fixtures and never send them anywhere.

export function hay6740030(): Record<string, unknown> {
  return {
    isell_reference: "HAY-6740030",
    portfolio_id: "92870691",
    account_holder: "Ms Casey Leigh",
    hm_booking_reference: "16326326",
    supplier_reference: "35135442",
    checked_at: "2026-12-15T13:15:00+00:00",
    accommodation: { hotel_name: "Flamingo Oasis Hotel", resort: "Benidorm", nights: 7, room_code: null, room_type: "Twin Room with Balcony", board_basis: "All Inclusive" },
    transfers_included: false,
    flights: {
      outbound: { flight_number: "TOM1642", departure_airport: "NCL", departure_datetime: "2027-05-08T07:05:00+01:00", arrival_airport: "ALC", arrival_datetime: "2027-05-08T11:00:00+02:00" },
      return: { flight_number: "TOM1643", departure_airport: "ALC", departure_datetime: "2027-05-15T12:00:00+02:00", arrival_airport: "NCL", arrival_datetime: "2027-05-15T13:55:00+01:00" },
    },
    party: { adults: 2, children: 1, infants: 1, total_passengers: 4 },
    passengers: [
      { title: "Miss", first_name: "Casey", last_name: "Leigh", date_of_birth: "2001-10-15", lead: true },
      { title: "Mr", first_name: "Bradley", last_name: "Dobson", date_of_birth: "1996-08-01", lead: false },
      { title: "Miss", first_name: "Renae", last_name: "Dobson", date_of_birth: "2024-10-28", lead: false },
      { title: "Miss", first_name: "Raina", last_name: "Dobson", date_of_birth: "2026-07-07", lead: false },
    ],
    lead_contact: { email: null, email_source: "none" },
    pricing: { currency: "GBP", gross_package_price: 1735.08, promo_discount: 0.0, service_charge: 50.0, gross_total_price: 1785.08 },
    departure_date: "2027-05-08",
    payment_due_date: "2027-01-30",
    payments: { currency: "GBP", deposit_paid: 500.0, deposit_method: "Cash", deposit_date: "2026-11-26", costings_deposit: 600.0, balance_due: 1285.08, balance_status: "due", direct_debit: false },
    flags: ["No email address shown on Passengers or Contact tab", "Costings deposit (£600.00) differs from Receipts total (£500.00)"],
  };
}

export function hay6765189(): Record<string, unknown> {
  return {
    isell_reference: "HAY-6765189",
    portfolio_id: "93108986",
    account_holder: "Mrs Diane Decosta",
    hm_booking_reference: "16359427",
    supplier_reference: "22203789/W26H",
    checked_at: "2026-12-18T09:18:00+00:00",
    accommodation: { hotel_name: "Playa Park Zensation", resort: "Corralejo", nights: 10, room_code: null, room_type: "one bedroom apartment", board_basis: "Bed and Breakfast" },
    transfers_included: false,
    flights: {
      outbound: { flight_number: "LS521", departure_airport: "NCL", departure_datetime: "2026-12-23T09:30:00+00:00", arrival_airport: "FUE", arrival_datetime: "2026-12-23T14:10:00+00:00" },
      return: { flight_number: "LS522", departure_airport: "FUE", departure_datetime: "2027-01-02T20:00:00+00:00", arrival_airport: "NCL", arrival_datetime: "2027-01-03T00:35:00+00:00" },
    },
    party: { adults: 2, children: 0, infants: 0, total_passengers: 2 },
    passengers: [
      { title: "Mrs", first_name: "Diane", last_name: "Decosta", date_of_birth: "1970-01-07", lead: true },
      { title: "Mr", first_name: "Mark", last_name: "Decosta", date_of_birth: "1973-05-26", lead: false },
    ],
    lead_contact: { email: "kxwitch@hotmail.co.uk", email_source: "contact_tab" },
    pricing: { currency: "GBP", gross_package_price: 2780.0, promo_discount: 0.0, service_charge: 0.0, gross_total_price: 2780.0 },
    departure_date: "2026-12-23",
    payment_due_date: "2026-12-15",
    payments: { currency: "GBP", deposit_paid: 2780.0, deposit_method: "Visa Debit", deposit_date: "2026-12-15", costings_deposit: 0.0, balance_due: 0.0, balance_status: "paid", direct_debit: false },
    flags: ["Email present on Contact tab only (missing from Passengers tab)", "Paid in full at booking; Costings deposit column shows £0.00"],
  };
}

/** A deep copy with a value set at a dotted path (a missing branch is created), for "what if this field is bad" cases. */
export function withPath(base: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
  const keys = path.split(".");
  let cursor = copy;
  for (const key of keys.slice(0, -1)) cursor = cursor[key] as Record<string, unknown>;
  const last = keys[keys.length - 1];
  if (value === undefined) delete cursor[last];
  else cursor[last] = value;
  return copy;
}

/** An Overview-only check (the normal payload): HAY-6740030 with a balance still to pay. */
export function overview6740030(): Record<string, unknown> {
  return {
    scope: "overview",
    isell_reference: "HAY-6740030",
    checked_at: "2026-12-20T09:00:00+00:00",
    departure_date: "2027-05-08",
    payment_due_date: "2027-01-30",
    payments: { currency: "GBP", amount_paid: 500.0, balance_due: 1285.08, balance_status: "due" },
    flags: [],
  };
}
