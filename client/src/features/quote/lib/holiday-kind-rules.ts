// Rules that depend on the holiday type for the Hotel Only and Flight Only kinds: which fields the
// forms show, the type-switch warning, and how the save payload is trimmed to what the type shows.
// Pure so it can be unit tested; the quote and booking forms and dialogs share it.
import { differenceInCalendarDays, isValid, parseISO } from "date-fns";
import type { QuoteHolidayKind } from "@/features/quote/lib/quote-form-sections";

/** The form fields these rules read. Both QuoteFormValues and BookingFormValues satisfy it. */
export interface HolidayScopeValues {
  nights: number | string;
  flightExtra: boolean;
  starRating: string;
  accommodationId: string;
  boardBasisId: string;
  roomType: string;
  resort: string;
  checkInDate: string;
  checkInTime: string;
  transferType: string;
  preBookedSeats: string;
  flightMeals: string;
  outboundDepartAirportId: string;
  outboundArriveAirportId: string;
  outboundDepartDate: string;
  outboundDepartTime: string;
  outboundArriveDate: string;
  outboundArriveTime: string;
  outboundFlightNumber: string;
  outboundConnectingLegs: unknown[];
  inboundDepartAirportId: string;
  inboundArriveAirportId: string;
  inboundDepartDate: string;
  inboundDepartTime: string;
  inboundArriveDate: string;
  inboundArriveTime: string;
  inboundFlightNumber: string;
  inboundConnectingLegs: unknown[];
}

export type FlightDirection = "outbound" | "inbound";

const has = (v: string | null | undefined): boolean => typeof v === "string" && v.trim() !== "";

/** Whole days between the outbound and inbound departure dates; 0 unless both exist and the return is not before. */
export function flightOnlyNights(outboundDepartDate: string | null | undefined, inboundDepartDate: string | null | undefined): number {
  if (!has(outboundDepartDate) || !has(inboundDepartDate)) return 0;
  const out = parseISO(outboundDepartDate as string);
  const back = parseISO(inboundDepartDate as string);
  if (!isValid(out) || !isValid(back)) return 0;
  return Math.max(0, differenceInCalendarDays(back, out));
}

/** Whether anything is filled in for one flight direction (including connecting legs). */
export function flightDirectionFilled(values: HolidayScopeValues, direction: FlightDirection): boolean {
  if (direction === "outbound") {
    return (
      has(values.outboundDepartAirportId) ||
      has(values.outboundArriveAirportId) ||
      has(values.outboundDepartDate) ||
      has(values.outboundDepartTime) ||
      has(values.outboundArriveDate) ||
      has(values.outboundArriveTime) ||
      has(values.outboundFlightNumber) ||
      (values.outboundConnectingLegs ?? []).length > 0
    );
  }
  return (
    has(values.inboundDepartAirportId) ||
    has(values.inboundArriveAirportId) ||
    has(values.inboundDepartDate) ||
    has(values.inboundDepartTime) ||
    has(values.inboundArriveDate) ||
    has(values.inboundArriveTime) ||
    has(values.inboundFlightNumber) ||
    (values.inboundConnectingLegs ?? []).length > 0
  );
}

export function hasFlightData(values: HolidayScopeValues): boolean {
  return flightDirectionFilled(values, "outbound") || flightDirectionFilled(values, "inbound");
}

/** The hotel itself: property, board type, room type, star rating or check-in. */
export function hasHotelData(values: HolidayScopeValues): boolean {
  return (
    has(values.accommodationId) ||
    has(values.boardBasisId) ||
    has(values.roomType) ||
    has(values.starRating) ||
    has(values.checkInDate) ||
    has(values.checkInTime)
  );
}

/** A transfer type other than the "None" placeholder counts as filled in. */
export function hasTransferData(values: HolidayScopeValues): boolean {
  return has(values.transferType) && values.transferType.trim().toLowerCase() !== "none";
}

/**
 * Whether an existing Hotel Only record opens with its flight rows shown as the Flight extra. Decided
 * once from the loaded values, so reopening and saving never deletes flights that were already saved.
 */
export function shouldSeedFlightExtra(kind: QuoteHolidayKind, values: HolidayScopeValues): boolean {
  return kind === "hotel-only" && !values.flightExtra && hasFlightData(values);
}

export interface HolidayFieldFlags {
  /** Nights stepper in Travel (Flight Only derives nights from the flight dates). */
  showNights: boolean;
  showTransfer: boolean;
  /** Flight meals and pre-booked seats in Travel. */
  showFlightExtras: boolean;
  /** The Flight add-on in Extras (Hotel Only only). */
  offerFlightExtra: boolean;
  /** Star rating on the Hotel section (Hotel Only only). */
  showStarRating: boolean;
}

/** Which of the kind-dependent fields to show. Other kinds keep today's behaviour. */
export function holidayFieldFlags(kind: QuoteHolidayKind, flightExtra: boolean): HolidayFieldFlags {
  return {
    showNights: kind !== "flight-only",
    showTransfer: kind !== "hotel-only" && kind !== "flight-only",
    showFlightExtras: kind === "hotel-only" ? flightExtra : kind !== "hot-tub",
    offerFlightExtra: kind === "hotel-only",
    showStarRating: kind === "hotel-only",
  };
}

export interface TypeSwitchWarning {
  title: string;
  body: string;
}

function joinWords(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * The confirmation to ask before an existing record changes type, or null when nothing is lost. The body
 * names what the save will remove. Only the save removes data, so the form keeps the typed values if the
 * user switches back.
 */
export function typeSwitchWarning(
  from: QuoteHolidayKind,
  to: QuoteHolidayKind,
  values: HolidayScopeValues,
  noun: "quote" | "booking",
): TypeSwitchWarning | null {
  if (from === to) return null;
  const items: string[] = [];
  let title = "";
  if (to === "hotel-only") {
    title = "Change to Hotel only?";
    // With the Flight extra already on, the flights and their meals and seats are kept.
    if (!values.flightExtra) {
      if (hasFlightData(values)) items.push("flights");
      if (has(values.preBookedSeats)) items.push("pre-booked seats");
      if (values.flightMeals === "Yes") items.push("flight meals");
    }
    if (hasTransferData(values)) items.push("transfer type");
  } else if (to === "flight-only") {
    title = "Change to Flight only?";
    if (hasHotelData(values)) items.push("hotel");
    if (hasTransferData(values)) items.push("transfer type");
  } else {
    return null;
  }
  if (items.length === 0) return null;
  return { title, body: `The ${joinWords(items)} on this ${noun} will be removed when you save.` };
}

/** Form values that empty every flight field (used when the Flight extra is removed). */
export const EMPTY_FLIGHT_FIELDS = {
  outboundDepartAirportId: "",
  outboundArriveAirportId: "",
  outboundDepartDate: "",
  outboundDepartTime: "",
  outboundArriveDate: "",
  outboundArriveTime: "",
  outboundFlightNumber: "",
  outboundConnectingLegs: [],
  inboundDepartAirportId: "",
  inboundArriveAirportId: "",
  inboundDepartDate: "",
  inboundDepartTime: "",
  inboundArriveDate: "",
  inboundArriveTime: "",
  inboundFlightNumber: "",
  inboundConnectingLegs: [],
} as const;

/** Star rating from the form's select ("1".."5" or empty) to the API's integer, or null when unset. */
export function starRatingToApi(value: string | null | undefined): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

/** Validation copy of the values where a hidden nights field cannot fail the "at least 1" rule (Flight Only). */
export function withMinimumNights<T extends { nights?: unknown }>(values: T, enabled: boolean): T {
  if (!enabled) return values;
  const n = Number(values.nights);
  return Number.isFinite(n) && n >= 1 ? values : { ...values, nights: 1 };
}

/** The API's star rating (integer or null) as the form's select value ("" when unset). */
export function starRatingToForm(value: number | null | undefined): string {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5 ? String(value) : "";
}

/** What the forms already send for "no transfer" (quote_table.transfer_type is NOT NULL). */
export const NO_TRANSFER = "None";

export type PayloadMode = "create" | "edit";

export interface ScopeOptions {
  mode: PayloadMode;
  /** Quotes carry connecting legs; bookings do not. */
  connectingLegs: boolean;
  /**
   * Edit only: the form values as the record was opened, and the kind it had then. A section is only
   * deleted when the record is new, the type was changed in this session, or the user removed that
   * section in this session. An existing record that was already this kind sends nothing for the hidden
   * sections, so legacy data on it is never wiped by an unrelated save.
   */
  baseline?: HolidayScopeValues;
  initialKind?: QuoteHolidayKind;
}

/** True when hidden sections may be cleared outright: a new record, or the type was switched this session. */
export function clearsHiddenSections(kind: QuoteHolidayKind, { mode, baseline, initialKind }: ScopeOptions): boolean {
  return mode === "create" || !baseline || initialKind !== kind;
}

/**
 * Trims a payload built the package way down to what Hotel Only / Flight Only shows. Where a hidden
 * section is cleared, edit uses the explicit null (or empty list) signal and create leaves it out. Every
 * other kind is returned untouched, so existing payloads do not change.
 */
export function scopePayloadForKind<T extends object>(
  payload: T,
  values: HolidayScopeValues,
  kind: QuoteHolidayKind,
  options: ScopeOptions,
): T {
  if (kind !== "hotel-only" && kind !== "flight-only") return payload;
  const { mode, connectingLegs, baseline } = options;
  const isEdit = mode === "edit";
  const fresh = clearsHiddenSections(kind, options);
  const out = { ...payload } as Record<string, unknown>;
  const drop = (key: string) => {
    delete out[key];
  };
  const clear = (key: string, emptyValue: unknown) => {
    if (isEdit) out[key] = emptyValue;
    else drop(key);
  };
  const clearDirection = (direction: FlightDirection) => {
    clear(`${direction}Flight`, null);
    // Bookings have no connecting legs; on create the (empty) key is simply dropped.
    if (connectingLegs || !isEdit) clear(`${direction}ConnectingLegs`, []);
  };
  const dropDirection = (direction: FlightDirection) => {
    drop(`${direction}Flight`);
    drop(`${direction}ConnectingLegs`);
  };
  // A direction that is empty now: delete it if it was cleared this session, else leave the rows alone.
  const emptyDirection = (direction: FlightDirection) => {
    if (fresh || (baseline && flightDirectionFilled(baseline, direction))) clearDirection(direction);
    else dropDirection(direction);
  };

  // Transfer type is hidden on both new types.
  // The column is NOT NULL, so "cleared" means the app's existing "no transfer" value.
  // On create the key is left out so the column default applies.
  if (fresh && isEdit) out.transfer_type = NO_TRANSFER;
  else drop("transfer_type");

  if (kind === "hotel-only") {
    if (values.flightExtra) {
      if (!flightDirectionFilled(values, "outbound")) emptyDirection("outbound");
      if (!flightDirectionFilled(values, "inbound")) emptyDirection("inbound");
    } else {
      emptyDirection("outbound");
      emptyDirection("inbound");
      // Flight meals and seats are hidden here: clear them only when the flights were removed this session.
      if (fresh || (baseline && hasFlightData(baseline))) {
        clear("pre_booked_seats", null);
        out.flight_meals = false;
      } else {
        drop("pre_booked_seats");
        drop("flight_meals");
      }
    }
    const primary = out.primaryAccommodation;
    if (primary && typeof primary === "object") {
      const rating = starRatingToApi(values.starRating);
      const withRating: Record<string, unknown> = { ...(primary as Record<string, unknown>) };
      if (rating !== null) withRating.star_rating = rating;
      else if (isEdit) withRating.star_rating = null;
      else delete withRating.star_rating;
      out.primaryAccommodation = withRating;
    }
  } else {
    // No hotel row on a Flight Only record. A new record or a switch this session removes any hotel row.
    if (fresh) clear("primaryAccommodation", null);
    else drop("primaryAccommodation");
    if (!flightDirectionFilled(values, "inbound")) emptyDirection("inbound");
    if (has(values.outboundDepartDate) && has(values.inboundDepartDate)) {
      out.num_of_nights = flightOnlyNights(values.outboundDepartDate, values.inboundDepartDate);
    } else if (fresh || (baseline && has(baseline.inboundDepartDate))) {
      // One-way: 0 nights for a new record, a switched type, or when the return was cleared this session.
      out.num_of_nights = 0;
    } else {
      drop("num_of_nights");
    }
  }
  return out as T;
}
