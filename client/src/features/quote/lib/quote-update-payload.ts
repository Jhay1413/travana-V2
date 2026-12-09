// Builds the PATCH /quotes/:id payload from the quote form values. Moved out of the edit dialog so it can be
// unit tested; behaviour is unchanged for existing holiday types.
import { holidayKindFromName } from "@/features/quote/lib/quote-form-sections";
import { scopePayloadForKind } from "@/features/quote/lib/holiday-kind-rules";
import type { QuoteFormValues } from "@/features/quote/types";

type ExtrasRows = Pick<
  QuoteFormValues,
  "transfers" | "carHires" | "attractionTickets" | "loungePasses" | "airportParkings" | "extraAccommodations"
>;

function buildExtrasPayload(values: ExtrasRows) {
  const buildDateTime = (date: string, time: string) => {
    if (!date) return null;
    return time ? `${date}T${time}:00` : `${date}T00:00:00`;
  };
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

function typeName(id: string, types: { id: string; name: string | null }[] | undefined): string {
  return types?.find((p) => p.id === id)?.name || id;
}

export function buildQuoteUpdatePayload(
  values: QuoteFormValues,
  packageTypesData: { id: string; name: string | null }[] | undefined,
  /** The form values as the record was opened; lets a save leave hidden sections alone (see scopePayloadForKind). */
  baseline?: QuoteFormValues,
) {
  const packageTypeName =
    packageTypesData?.find((p) => p.id === values.packageType)?.name || values.packageType;
  const isHotTubBreak = packageTypeName === "Hot Tub Break";
  const isCruise = packageTypeName === "Cruise Package";
  const showFlights = !isHotTubBreak && !(isCruise && values.cruiseOnly);

  const buildDateTime = (date: string, time: string) => {
    if (!date) return null;
    return time ? `${date}T${time}:00` : `${date}T00:00:00`;
  };

  const commissionValue = Number(values.commission) || 0;

  const payload: Record<string, unknown> = {
    holiday_type_id: values.packageType || null,
    title: values.quoteTitle || null,
    quote_ref: values.quoteLink || null,
    lead_source: values.leadSource || null,
    quote_status: values.status,
    main_tour_operator_id: values.tourOperatorId || null,
    travel_date: values.travelDate || null,
    num_of_nights: values.nights,
    adult: values.passengersAdults,
    child: values.passengersChildren,
    infant: values.passengersInfants,
    childAges: values.childAges ?? [],
    transfer_type: values.transferType || null,
    // Hot Tub Break hides these fields, so clear any stale value.
    pre_booked_seats: isHotTubBreak ? null : values.preBookedSeats || null,
    flight_meals: isHotTubBreak ? false : values.flightMeals === "Yes",
    sales_price: String(values.price || 0),
    package_commission: String(commissionValue),
    discounts: String(values.discount || 0),
    service_charge: String(values.serviceCharge || 0),
    price_per_person: String(values.pricePerPerson || 0),
    country: values.country || null,
    destination: values.destination || null,
    resort: values.resort || null,
    not_for_social: values.not_for_social === true,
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

  if (isHotTubBreak) {
    payload.lodge_id = values.lodgeId || null;
  }

  if (isCruise) {
    payload.cruiseTitle = values.cruiseTitle || null;
    payload.cruiseLine = values.cruiseLine || null;
    payload.shipName = values.shipName || null;
    payload.cruiseDate = values.cruiseDate || null;
    payload.cabinType = values.cabinType || null;
    payload.cabinNumber = values.cabinNumber || null;
    payload.embarkation = values.embarkation || null;
    payload.debarkation = values.debarkation || null;
    payload.cruiseExtras = values.cruiseExtras || null;
    payload.cruiseOnly = values.cruiseOnly;
    payload.preCruiseStay = values.preCruiseStay ?? 0;
    payload.postCruiseStay = values.postCruiseStay ?? 0;
    payload.cruiseItinerary = values.cruiseItinerary ?? [];
  }

  Object.assign(payload, buildExtrasPayload(values));

  payload.tags = values.tags ?? [];

  // Hotel Only / Flight Only drop what they do not show; every other type is returned as built.
  return scopePayloadForKind(payload, values, holidayKindFromName(packageTypeName), {
    mode: "edit",
    connectingLegs: true,
    baseline,
    initialKind: baseline ? holidayKindFromName(typeName(baseline.packageType, packageTypesData)) : undefined,
  });
}
