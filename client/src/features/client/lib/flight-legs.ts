import type { QuoteDisplay } from "@/features/quote/components/quote-types";

export type FlightLeg = QuoteDisplay["flights"]["outbound"];

/** A leg counts as real only when something was actually entered (the display object fills blanks with ""). */
export function legHasData(leg: FlightLeg): boolean {
  return Boolean(leg.from || leg.to || leg.departDate || leg.arriveDate || leg.flightNo);
}

/** True when a return (inbound) flight was really added. Unlike the package timeline, a return date alone does not count. */
export function hasInboundFlight(q: Pick<QuoteDisplay, "flights">): boolean {
  return legHasData(q.flights.inbound) || q.flights.inboundConnecting.some(legHasData);
}

/** True when any flight leg was really added. */
export function hasAnyFlight(q: Pick<QuoteDisplay, "flights">): boolean {
  return legHasData(q.flights.outbound) || q.flights.outboundConnecting.some(legHasData) || hasInboundFlight(q);
}
