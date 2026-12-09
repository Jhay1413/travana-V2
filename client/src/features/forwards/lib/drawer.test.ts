import { describe, expect, it } from "vitest";
import { DEFAULT_DRAWER_SORT, buildDrawer, nextSort, sortDrawerRows } from "./drawer";
import { monthBookingRow } from "./test-data";

const rows = [
  monthBookingRow({ bookingId: "1", clientName: "A", paymentDate: "2026-12-14", commission: 100, agentName: "Zed" }),
  monthBookingRow({ bookingId: "2", clientName: "B", paymentDate: "2026-12-11", commission: 300, agentName: null }),
  monthBookingRow({ bookingId: "3", clientName: "C", paymentDate: "2026-12-22", commission: 200, agentName: "Amy" }),
];
const ids = (s: Parameters<typeof sortDrawerRows>[1]) => sortDrawerRows(rows, s).map((r) => r.bookingId);

describe("drawer sorting", () => {
  it("sorts by paid date", () => {
    expect(ids({ key: "paymentDate", dir: "asc" })).toEqual(["2", "1", "3"]);
    expect(ids({ key: "paymentDate", dir: "desc" })).toEqual(["3", "1", "2"]);
  });
  it("sorts by commission", () => {
    expect(ids({ key: "commission", dir: "desc" })).toEqual(["2", "3", "1"]);
    expect(ids({ key: "commission", dir: "asc" })).toEqual(["1", "3", "2"]);
  });
  it("sorts by agent with Unassigned as a name", () => {
    expect(ids({ key: "agent", dir: "asc" })).toEqual(["3", "2", "1"]);
  });
  it("breaks full ties by booking id", () => {
    const tied = [monthBookingRow({ bookingId: "b" }), monthBookingRow({ bookingId: "a" })];
    expect(sortDrawerRows(tied, { key: "commission", dir: "desc" }).map((r) => r.bookingId)).toEqual(["a", "b"]);
  });
  it("does not mutate its input", () => {
    sortDrawerRows(rows, { key: "commission", dir: "desc" });
    expect(rows.map((r) => r.bookingId)).toEqual(["1", "2", "3"]);
  });
  it("toggles direction on the same key and picks a natural start on a new key", () => {
    expect(nextSort(DEFAULT_DRAWER_SORT, "paymentDate")).toEqual({ key: "paymentDate", dir: "desc" });
    expect(nextSort(DEFAULT_DRAWER_SORT, "commission")).toEqual({ key: "commission", dir: "desc" });
    expect(nextSort(DEFAULT_DRAWER_SORT, "agent")).toEqual({ key: "agent", dir: "asc" });
  });
});

describe("buildDrawer", () => {
  it("maps rows and writes the totals line", () => {
    const m = buildDrawer(
      { month: "2026-12", travelFrom: "2027-02-05", travelTo: "2027-03-04", bookings: rows, totals: { bookings: 3, commission: 600, commissionPaid: 400, commissionUnpaid: 200, sales: 9000 } },
      DEFAULT_DRAWER_SORT,
    );
    expect(m.totals).toBe("3 bookings · £600 commission · £400 on paid balances · £200 on unpaid balances");
    expect(m.window).toBe("Holidays departing 5 Feb to 4 Mar 2027");
    expect(m.rows[0]).toMatchObject({ bookingId: "2", agent: "Unassigned", paidOn: "Fri 11 Dec", travelDate: "5 Feb 2027", commission: "£300" });
    expect(m.empty).toBe(false);
  });
  it("is empty with no bookings", () => {
    expect(
      buildDrawer({ month: "2026-12", travelFrom: "2027-02-05", travelTo: "2027-03-04", bookings: [], totals: { bookings: 0, commission: 0, commissionPaid: 0, commissionUnpaid: 0, sales: 0 } }, DEFAULT_DRAWER_SORT).empty,
    ).toBe(true);
  });
});
