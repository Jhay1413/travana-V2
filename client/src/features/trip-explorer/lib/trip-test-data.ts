import type { TripRow } from "@shared/trip-explorer/trip-explorer.contract";

/** A booking row with sensible defaults; tests override only what they care about. */
export function tripRow(overrides: Partial<TripRow> = {}): TripRow {
  return {
    id: "booking:b1",
    kind: "booking",
    entityId: "b1",
    transactionId: "t1",
    clientId: "c1",
    clientName: "Sarah Henderson",
    title: "Lanzarote · 7 nights",
    reference: null,
    destination: "Lanzarote",
    status: "booking:BOOKED",
    travelDate: "2027-02-05",
    nights: 7,
    adults: 2,
    children: 2,
    infants: 0,
    guests: 4,
    price: 3960,
    profit: 312,
    createdAt: "2026-11-02T10:00:00.000Z",
    agentId: "u1",
    agentName: "James Love",
    source: "WHATSAPP",
    ...overrides,
  };
}
