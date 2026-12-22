import type { IsellImportPreview, IsellPreviewForm, IsellPreviewFormKey } from "@/features/isell-import";
import { defaultBookingFormValues, type BookingFormValues } from "@/features/booking/types";

// Pure helpers for "Fill from iSell" in the booking form: iSell's values -> the form's values, which fields would be replaced,
// and which field to highlight for something Travana could not match. No React, no network.

// Compile-time guard: every key iSell can fill is a real booking form field.
type AssertTrue<T extends true> = T;
export type IsellKeysAreFormKeys = AssertTrue<IsellPreviewFormKey extends keyof BookingFormValues ? true : false>;

/** Everything iSell fills, with the holiday type first so the sections it switches on are in place before the rest. */
export const ISELL_FILL_KEYS: ReadonlyArray<keyof BookingFormValues> = [
  "packageType",
  "haysRef",
  "supplierRef",
  "tourOperatorId",
  "travelDate",
  "nights",
  "passengersAdults",
  "passengersChildren",
  "passengersInfants",
  "childAges",
  "parkId",
  "lodgeId",
  "country",
  "destination",
  "resort",
  "accommodationId",
  "boardBasisId",
  "roomType",
  "checkInDate",
  // Cruise section, then the hotel stays around it (the stay hook reads preCruiseStay / postCruiseStay / cruiseDate).
  "cruiseTitle",
  "cruiseLine",
  "shipName",
  "cruiseDate",
  "cabinType",
  "cabinNumber",
  "embarkation",
  "debarkation",
  "cruiseOnly",
  "preCruiseStay",
  "postCruiseStay",
  "cruiseItinerary",
  "extraAccommodations",
  "outboundDepartAirportId",
  "outboundArriveAirportId",
  "outboundDepartDate",
  "outboundDepartTime",
  "outboundArriveDate",
  "outboundArriveTime",
  "outboundFlightNumber",
  "outboundConnectingLegs",
  "inboundDepartAirportId",
  "inboundArriveAirportId",
  "inboundDepartDate",
  "inboundDepartTime",
  "inboundArriveDate",
  "inboundArriveTime",
  "inboundFlightNumber",
  "inboundConnectingLegs",
  "price",
  "commission",
  "discount",
  "serviceCharge",
  "transfers",
];

/**
 * Flight dates follow the check-in date in the same commit as a fill (an effect that only runs when check-in or nights change).
 * They are set again once that effect has run, so iSell's own dates stay. Commission is protected by the commission mark instead.
 */
export const ISELL_REAPPLY_KEYS: ReadonlyArray<keyof BookingFormValues> = [
  // The cruise stay hook sets every extra accommodation's check-in to the cruise date when that changes.
  "extraAccommodations",
  "outboundDepartDate",
  "outboundDepartTime",
  "outboundArriveDate",
  "outboundArriveTime",
  "inboundDepartDate",
  "inboundDepartTime",
  "inboundArriveDate",
  "inboundArriveTime",
];

const LABELS: Partial<Record<keyof BookingFormValues, string>> = {
  packageType: "Holiday type",
  supplierRef: "Supplier ref",
  tourOperatorId: "Tour operator",
  travelDate: "Travel date",
  nights: "Nights",
  passengersAdults: "Travellers",
  passengersChildren: "Travellers",
  passengersInfants: "Travellers",
  childAges: "Child ages",
  country: "Country",
  destination: "Destination",
  resort: "Resort",
  parkId: "Park",
  lodgeId: "Lodge",
  accommodationId: "Hotel",
  cruiseTitle: "Cruise",
  cruiseLine: "Cruise line",
  shipName: "Ship",
  cruiseDate: "Cruise date",
  cabinType: "Cabin",
  cabinNumber: "Cabin",
  embarkation: "Ports",
  debarkation: "Ports",
  cruiseOnly: "Cruise only",
  preCruiseStay: "Hotel stays",
  postCruiseStay: "Hotel stays",
  cruiseItinerary: "Itinerary",
  extraAccommodations: "Hotel stays",
  boardBasisId: "Board basis",
  roomType: "Room type",
  checkInDate: "Check-in date",
  price: "Price",
  commission: "Commission",
  discount: "Discount",
  serviceCharge: "Service charge",
  transfers: "Transfers",
};

const isFlightKey = (key: keyof BookingFormValues): boolean => /^(outbound|inbound)/.test(key);

export function fieldLabel(key: IsellPreviewFormKey | "elements"): string {
  if (key === "elements") return "Parts of the booking";
  if (key === "outboundConnectingLegs" || key === "inboundConnectingLegs") return "Flights";
  if (/^(outbound|inbound)(Depart|Arrive)AirportId$/.test(key)) return key.startsWith("outbound") ? "Outbound flight airport" : "Inbound flight airport";
  return LABELS[key] ?? key;
}

/** iSell's values as booking form values. Transfers become full Extras rows (included in the package, no cost). */
export function previewToFormValues(form: IsellPreviewForm): Partial<BookingFormValues> {
  const { transfers, ...rest } = form;
  const values: Partial<BookingFormValues> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined) Object.assign(values, { [key]: value });
  }
  if (transfers && transfers.length > 0) {
    values.transfers = transfers.map((t) => ({
      bookingRef: t.bookingRef,
      tourOperatorId: "",
      pickUpLocation: "",
      dropOffLocation: "",
      pickUpDate: "",
      pickUpTime: "",
      dropOffDate: "",
      dropOffTime: "",
      note: t.note,
      cost: 0,
      commission: 0,
      isIncludedInPackage: t.isIncludedInPackage,
    }));
  }
  return values;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** True when the staff (not the form's own start-up) put a value in this field. */
export function isFilledByStaff(key: keyof BookingFormValues, value: unknown, isExisting: boolean): boolean {
  // A new form picks "Package Holiday" by itself, so only a saved booking's type counts as the staff's.
  if (key === "packageType") return isExisting && value !== "" && value != null;
  if (value === "" || value === null || value === undefined) return false;
  if (Array.isArray(value) && value.length === 0) return false;
  return !same(value, defaultBookingFormValues[key]);
}

/**
 * The form fields that already hold the staff's own values and that iSell would change. Empty (or untouched default) fields are
 * never in the list, and neither is the HAY reference itself, so a first fill of a new form never asks.
 */
export function replacedFields(current: BookingFormValues, incoming: Partial<BookingFormValues>, opts: { isExisting: boolean }): Array<keyof BookingFormValues> {
  const out: Array<keyof BookingFormValues> = [];
  for (const key of ISELL_FILL_KEYS) {
    if (key === "haysRef") continue;
    const next = incoming[key];
    if (next === undefined) continue;
    if (isFilledByStaff(key, current[key], opts.isExisting) && !same(current[key], next)) out.push(key);
  }
  return out;
}

/** "Hotel, Price, Flights": what the confirm dialog lists (one name per group, in form order). */
export function changedLabels(keys: ReadonlyArray<keyof BookingFormValues>): string[] {
  const labels: string[] = [];
  for (const key of keys) {
    const label = isFlightKey(key) ? "Flights" : (LABELS[key] ?? key);
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}

/** The form field to put the "pick this" message on, or null when it has no single field (flight legs, unread parts). */
export function errorFieldFor(field: IsellPreviewFormKey | "elements"): keyof BookingFormValues | null {
  if (field === "elements" || field === "outboundConnectingLegs" || field === "inboundConnectingLegs" || field === "extraAccommodations") return null;
  if (field === "childAges") return "passengersChildren";
  return field;
}

/** Only the keys that need a second pass after the form's own effects. */
export function reapplyValues(values: Partial<BookingFormValues>): Partial<BookingFormValues> {
  const out: Partial<BookingFormValues> = {};
  for (const key of ISELL_REAPPLY_KEYS) {
    if (values[key] !== undefined) Object.assign(out, { [key]: values[key] });
  }
  return out;
}

/** What the notice lists for the staff: every unresolved part with its label, what iSell showed and the reason. */
export function unresolvedLines(preview: IsellImportPreview): Array<{ label: string; isellValue: string | null; message: string }> {
  return preview.unresolved.map((u) => ({ label: fieldLabel(u.field), isellValue: u.isellValue, message: u.message }));
}

/**
 * The form clears the lodge whenever the park changes (so a hand-picked park never keeps another park's lodge). A fill sets the
 * park and the lodge together, so that reset must be skipped once: needed only when the park actually changes.
 */
export function needsLodgeResetSkip(currentParkId: string | undefined, incoming: Partial<BookingFormValues>): boolean {
  return incoming.parkId !== undefined && incoming.parkId !== (currentParkId ?? "");
}

/** Fields a fill never clears when iSell has nothing for them: the ones it always sets, the type (the form picks one itself), and the extras lists. */
const NEVER_CLEARED: ReadonlySet<keyof BookingFormValues> = new Set<keyof BookingFormValues>(["haysRef", "travelDate", "discount", "serviceCharge", "packageType", "transfers", "extraAccommodations"]);

/**
 * iSell's values for this fill PLUS a reset to the form's default for every field iSell owns that this booking has nothing for
 * (an unmatched operator, hotel or board, a hotel when it is now a lodge, a lodge when it is now a hotel...). Without it a second
 * fill would keep the previous booking's operator, hotel or board next to the new one.
 */
export function withResets(incoming: Partial<BookingFormValues>): { values: Partial<BookingFormValues>; resetKeys: Array<keyof BookingFormValues> } {
  const values: Partial<BookingFormValues> = { ...incoming };
  const resetKeys: Array<keyof BookingFormValues> = [];
  for (const key of ISELL_FILL_KEYS) {
    if (NEVER_CLEARED.has(key) || incoming[key] !== undefined) continue;
    Object.assign(values, { [key]: defaultBookingFormValues[key] });
    resetKeys.push(key);
  }
  return { values, resetKeys };
}

/** The labels of the staff's own values that a fill would clear (iSell has nothing for them). */
export function clearedLabels(current: BookingFormValues, resetKeys: ReadonlyArray<keyof BookingFormValues>, isExisting: boolean): string[] {
  return changedLabels(resetKeys.filter((key) => isFilledByStaff(key, current[key], isExisting)));
}
