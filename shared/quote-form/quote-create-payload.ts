// Builds the create-quote payload from the quote form values. Shared so the server can build the same payload
// (community "Add to social posts"); the client file re-exports it.
import { holidayKindFromName } from "./holiday-kind";
import { scopePayloadForKind } from "./holiday-kind-rules";
import type { QuoteFormValues, CreateQuoteData } from "./quote-form.types";

export type { QuoteFormValues };

function buildDateTime(date: string, time: string): string | null {
  if (!date) return null;
  return time ? `${date}T${time}:00` : `${date}T00:00:00`;
}

type ExtrasRows = Pick<
  QuoteFormValues,
  "transfers" | "carHires" | "attractionTickets" | "loungePasses" | "airportParkings" | "extraAccommodations"
>;

function buildExtrasPayload(values: ExtrasRows) {
  return {
    transfers: values.transfers.map(t => ({
      booking_ref: t.bookingRef || null,
      tour_operator_id: t.tourOperatorId || null,
      pick_up_location: t.pickUpLocation || null,
      drop_off_location: t.dropOffLocation || null,
      pick_up_time: buildDateTime(t.pickUpDate, t.pickUpTime),
      drop_off_time: buildDateTime(t.dropOffDate, t.dropOffTime),
      note: t.note || null,
      cost: String(t.cost || 0),
      commission: String(t.commission || 0),
      is_included_in_package: t.isIncludedInPackage,
    })),
    carHires: values.carHires.map(c => ({
      booking_ref: c.bookingRef || null,
      tour_operator_id: c.tourOperatorId || null,
      pick_up_location: c.pickUpLocation || null,
      drop_off_location: c.dropOffLocation || null,
      pick_up_time: buildDateTime(c.pickUpDate, c.pickUpTime),
      drop_off_time: buildDateTime(c.dropOffDate, c.dropOffTime),
      no_of_days: c.noOfDays,
      driver_age: c.driverAge,
      cost: String(c.cost || 0),
      commission: String(c.commission || 0),
      is_included_in_package: c.isIncludedInPackage,
    })),
    attractionTickets: values.attractionTickets.map(t => ({
      booking_ref: t.bookingRef || null,
      tour_operator_id: t.tourOperatorId || null,
      ticket_type: t.ticketType || null,
      date_of_visit: t.dateOfVisit ? `${t.dateOfVisit}T00:00:00` : null,
      number_of_tickets: t.numberOfTickets,
      cost: String(t.cost || 0),
      commission: String(t.commission || 0),
      is_included_in_package: t.isIncludedInPackage,
    })),
    loungePasses: values.loungePasses.map(p => ({
      booking_ref: p.bookingRef || null,
      tour_operator_id: p.tourOperatorId || null,
      airport_id: p.airportId || null,
      terminal: p.terminal || null,
      date_of_usage: p.dateOfUsage ? `${p.dateOfUsage}T00:00:00` : null,
      note: p.note || null,
      cost: String(p.cost || 0),
      commission: String(p.commission || 0),
      is_included_in_package: p.isIncludedInPackage,
    })),
    airportParkings: values.airportParkings.map(p => ({
      booking_ref: p.bookingRef || null,
      tour_operator_id: p.tourOperatorId || null,
      airport_id: p.airportId || null,
      parking_type: p.parkingType || null,
      parking_date: p.parkingDate ? `${p.parkingDate}T00:00:00` : null,
      car_make: p.carMake || null,
      car_model: p.carModel || null,
      colour: p.colour || null,
      car_reg_number: p.carRegNumber || null,
      duration: p.duration || null,
      cost: String(p.cost || 0),
      commission: String(p.commission || 0),
      is_included_in_package: p.isIncludedInPackage,
    })),
    extraAccommodations: values.extraAccommodations.map(a => ({
      booking_ref: a.bookingRef || null,
      tour_operator_id: a.tourOperatorId || null,
      accomodation_id: a.accommodationId || null,
      board_basis_id: a.boardBasisId || null,
      room_type: a.roomType || null,
      check_in_date_time: buildDateTime(a.checkInDate, a.checkInTime),
      no_of_nights: a.noOfNights,
      cost: String(a.cost || 0),
      commission: String(a.commission || 0),
      is_included_in_package: a.isIncludedInPackage,
    })),
  };
}

export type QuotePayload = Omit<CreateQuoteData, "transaction_id"> & { transaction_id?: string };

export function buildQuotePayload(
  values: QuoteFormValues,
  packageTypesData: { id: string; name: string }[] | undefined
): QuotePayload {
  const packageTypeName =
    packageTypesData?.find((p) => p.id === values.packageType)?.name || values.packageType;
  const isHotTubBreak = packageTypeName === "Hot Tub Break";
  const isCruise = packageTypeName === "Cruise Package";
  const showFlights = !isHotTubBreak && !(isCruise && values.cruiseOnly);

  const commissionValue = Number(values.commission) || 0;

  const payload: Record<string, unknown> = {
    holiday_type_id: values.packageType,
    travel_date: values.travelDate || "",
    quote_type: "manual",
    num_of_nights: values.nights,
    adult: values.passengersAdults,
    child: values.passengersChildren,
    infant: values.passengersInfants,
    sales_price: String(values.price || 0),
    package_commission: String(commissionValue),
    discounts: String(values.discount || 0),
    service_charge: String(values.serviceCharge || 0),
    price_per_person: String(values.pricePerPerson || 0),
    title: values.quoteTitle || undefined,
    quote_ref: values.quoteLink || undefined,
    lead_source: values.leadSource || undefined,
    quote_status: values.status && values.status !== "draft" ? values.status : "QUOTE_IN_PROGRESS",
    main_tour_operator_id: values.tourOperatorId || undefined,
    not_for_social: values.not_for_social === true,
    transfer_type: values.transferType || undefined,
    // Hot Tub Break hides these fields, so never persist a stale value.
    pre_booked_seats: isHotTubBreak ? undefined : values.preBookedSeats || undefined,
    flight_meals: isHotTubBreak ? false : values.flightMeals === "Yes",
    country: values.country || undefined,
    destination: values.destination || undefined,
    resort: values.resort || undefined,
  };

  if (showFlights) {
    payload.outboundFlight = {
      departing_airport_id: values.outboundDepartAirportId || null,
      arrival_airport_id: values.outboundArriveAirportId || null,
      departure_date_time: buildDateTime(values.outboundDepartDate, values.outboundDepartTime),
      arrival_date_time: buildDateTime(values.outboundArriveDate, values.outboundArriveTime),
      flight_number: values.outboundFlightNumber || null,
    };
    payload.inboundFlight = {
      departing_airport_id: values.inboundDepartAirportId || null,
      arrival_airport_id: values.inboundArriveAirportId || null,
      departure_date_time: buildDateTime(values.inboundDepartDate, values.inboundDepartTime),
      arrival_date_time: buildDateTime(values.inboundArriveDate, values.inboundArriveTime),
      flight_number: values.inboundFlightNumber || null,
    };
    payload.outboundConnectingLegs = values.outboundConnectingLegs.map((leg) => ({
      departing_airport_id: leg.departAirportId || null,
      arrival_airport_id: leg.arriveAirportId || null,
      departure_date_time: buildDateTime(leg.departDate, leg.departTime),
      arrival_date_time: buildDateTime(leg.arriveDate, leg.arriveTime),
      flight_number: leg.flightNumber || null,
    }));
    payload.inboundConnectingLegs = values.inboundConnectingLegs.map((leg) => ({
      departing_airport_id: leg.departAirportId || null,
      arrival_airport_id: leg.arriveAirportId || null,
      departure_date_time: buildDateTime(leg.departDate, leg.departTime),
      arrival_date_time: buildDateTime(leg.arriveDate, leg.arriveTime),
      flight_number: leg.flightNumber || null,
    }));
  }

  if (!isHotTubBreak) {
    payload.primaryAccommodation = {
      accomodation_id: values.accommodationId || null,
      board_basis_id: values.boardBasisId || null,
      room_type: values.roomType || null,
      no_of_nights: values.nights || 0,
      check_in_date_time: buildDateTime(values.checkInDate, values.checkInTime),
    };
  }

  payload.pets = values.pets ?? 0;
  payload.childAges = values.childAges ?? [];

  if (isHotTubBreak) {
    payload.lodge_id = values.lodgeId || undefined;
  }

  if (isCruise) {
    payload.cruiseTitle = values.cruiseTitle || undefined;
    payload.cruiseLine = values.cruiseLine || undefined;
    payload.shipName = values.shipName || undefined;
    payload.cruiseDate = values.cruiseDate || undefined;
    payload.cabinType = values.cabinType || undefined;
    payload.cabinNumber = values.cabinNumber || undefined;
    payload.embarkation = values.embarkation || undefined;
    payload.debarkation = values.debarkation || undefined;
    payload.cruiseExtras = values.cruiseExtras || undefined;
    payload.cruiseOnly = values.cruiseOnly;
    payload.preCruiseStay = values.preCruiseStay ?? 0;
    payload.postCruiseStay = values.postCruiseStay ?? 0;
    payload.cruiseItinerary = values.cruiseItinerary ?? [];
  }

  Object.assign(payload, buildExtrasPayload(values));

  if (values.tags?.length) {
    payload.tags = values.tags;
  }

  // Hotel Only / Flight Only drop what they do not show; every other type is returned as built.
  return scopePayloadForKind(payload, values, holidayKindFromName(packageTypeName), { mode: "create", connectingLegs: true }) as unknown as QuotePayload;
}
