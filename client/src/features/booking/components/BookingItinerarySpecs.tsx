import { formatUKDate, formatLeadSource } from "@/features/quote/components/quote-types";
import { CruiseSpecs } from "@/features/quote/components/CruiseSpecs";
import { SpecRow } from "@/components/ui/spec-row";
import { normaliseHolidayTypeName } from "@/lib/holiday-type-name";

interface BookingItinerarySpecsProps {
  booking: any;
}

export function BookingItinerarySpecs({ booking }: BookingItinerarySpecsProps) {
  const packageType = booking.packageType?.toLowerCase() ?? "";
  // Hotel Only has no flight or transfer rows; Flight Only has no hotel, room, board or transfer rows.
  const trimmedType = normaliseHolidayTypeName(booking.packageType);
  const isHotelOnly = trimmedType === "hotel only";
  const isFlightOnly = trimmedType === "flight only";

  if (packageType.includes("hot tub")) {
    return (
      <div className="mt-3 grid gap-2 md:grid-cols-2" data-testid="grid-itinerary-specs">
        <div className="grid content-start gap-2" data-testid="col-itinerary-left">
          <SpecRow testId="travel-date" label="Travel Date" value={formatUKDate(booking.travelDate)} />
          <SpecRow testId="lodge-type" label="Lodge Type" value={booking.lodge?.type || "—"} />
          <SpecRow testId="pets" label="Pets" value={booking.pets} />
          <SpecRow
            testId="guests"
            label="Number of Guests"
            value={booking.passengers.adults + booking.passengers.children}
          />
        </div>
        <div className="grid content-start gap-2" data-testid="col-itinerary-right">
          <SpecRow testId="operator" label="Tour Operator" value={booking.commissions.tourOperator} />
          <SpecRow
            testId="passengers"
            label="Passengers"
            value={
              <>
                {booking.passengers.adults} Adults
                {booking.passengers.children ? `, ${booking.passengers.children} Children` : ""}
              </>
            }
          />
          <SpecRow testId="nights" label="Number of Nights" value={booking.nights} />
          <SpecRow testId="lead-source" label="Lead Source" value={formatLeadSource(booking.leadSource)} />
        </div>
      </div>
    );
  }

  if (packageType.includes("cruise")) {
    return <CruiseSpecs cruise={booking.cruise} nights={booking.nights} passengers={booking.passengers} />;
  }

  return (
    <div className="mt-3 grid gap-2 md:grid-cols-2" data-testid="grid-itinerary-specs">
      <div className="grid content-start gap-2" data-testid="col-itinerary-left">
        <SpecRow testId="travel-date" label="Travel Date" value={formatUKDate(booking.travelDate)} />
        {!isFlightOnly && <SpecRow testId="hotel" label="Hotel" value={booking.accommodation.property} />}
        {!isFlightOnly && <SpecRow testId="room" label="Room Type" value={booking.accommodation.roomType} />}
        {!isFlightOnly && <SpecRow testId="board" label="Board Basis" value={booking.accommodation.board} />}
        {!isHotelOnly && !isFlightOnly && (
          <SpecRow
            testId="transfer"
            label="Transfer Type"
            value={booking.transferType || "Private Transfer"}
          />
        )}
      </div>
      <div className="grid content-start gap-2" data-testid="col-itinerary-right">
        <SpecRow testId="operator" label="Tour Operator" value={booking.commissions.tourOperator} />
        {!isHotelOnly && (
          <SpecRow
            testId="departure-airport"
            label="Departure Airport"
            value={booking.flights.outbound.from}
          />
        )}
        <SpecRow
          testId="passengers"
          label="Passengers"
          value={
            <>
              {booking.passengers.adults} Adults
              {booking.passengers.children
                ? `, ${booking.passengers.children} Children (${booking.passengers.childAges.join(", ")})`
                : ""}
            </>
          }
        />
        <SpecRow testId="nights" label="Number of Nights" value={booking.nights} />
        <SpecRow testId="lead-source" label="Lead Source" value={formatLeadSource(booking.leadSource)} />
      </div>
    </div>
  );
}
