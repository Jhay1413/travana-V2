import type { ForwardBookingRow, ForwardMonthBookingRow, ForwardMonthRow, ForwardsOverview } from "../types";

export function monthRow(over: Partial<ForwardMonthRow> = {}): ForwardMonthRow {
  return {
    month: "2027-01",
    travelFrom: "2027-02-26",
    travelTo: "2027-03-28",
    bookings: 10,
    sales: 60000,
    commission: 6000,
    commissionPaid: 3000,
    commissionUnpaid: 3000,
    bookingsUnpaid: 4,
    lastYearCommission: 5000,
    target: 5000,
    breakEven: null,
    ...over,
  };
}

export function overview(over: Partial<ForwardsOverview> = {}): ForwardsOverview {
  const months = Array.from({ length: 12 }, (_, i) => monthRow({ month: `2026-${String(i + 1).padStart(2, "0")}` }));
  return {
    months,
    currentMonth: { month: "2026-12", commission: 5180, inSoFar: 3960, toCome: 1220, bookings: 28 },
    nextMonth: { month: "2027-01", commission: 6420, bookings: 34, lastYearCommission: 5300, travelFrom: "2027-02-26", travelTo: "2027-03-28" },
    next12: { commission: 85740, lastYearCommission: 73300, bookings: 400 },
    biggestMonth: { month: "2027-05", commission: 12950 },
    balances: { bookingsUnpaid: 3, commissionUnpaid: 1156, commissionPaid: 5000, paidShare: 0.89, lastUnpaidTravelDate: "2027-12-28" },
    byOperator: [],
    byAgent: [],
    ...over,
  };
}

export function bookingRow(over: Partial<ForwardBookingRow> = {}): ForwardBookingRow {
  return {
    bookingId: "b1",
    clientId: "c1",
    transactionId: "t1",
    clientName: "The Hendersons",
    title: "Sun break",
    destination: "Lanzarote",
    travelDate: "2027-02-05",
    paymentDate: "2026-12-11",
    operatorName: "TUI",
    commission: 312,
    fullyPaid: true,
    ...over,
  };
}

export function monthBookingRow(over: Partial<ForwardMonthBookingRow> = {}): ForwardMonthBookingRow {
  return { ...bookingRow(), agentName: "Tina Hay", ...over };
}
