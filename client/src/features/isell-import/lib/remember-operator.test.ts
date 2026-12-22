import { describe, expect, it } from "vitest";
import type { IsellImportPreview } from "../types";
import { operatorToRemember, operatorsToRemember } from "./remember-operator";

const preview = (over: Partial<IsellImportPreview> = {}): IsellImportPreview => ({
  hayRef: "HAY-1000001",
  isellBookingId: "1",
  status: "Confirmed",
  alreadyInTravana: null,
  isellSupplier: "Easyjet Holidays Limited",
  form: { haysRef: "HAY-1000001", travelDate: "2027-09-11", discount: 0, serviceCharge: 0 },
  unresolved: [],
  pendingCatalogue: [],
  extraRowSuppliers: [],
  notes: [],
  ...over,
});
const unresolvedOperator = { field: "tourOperatorId" as const, isellValue: "Easyjet Holidays", problemCode: "TOUR_OPERATOR_UNKNOWN" as const, message: "Pick" };

describe("operatorToRemember", () => {
  it("remembers the pick when Travana could not match the operator", () => {
    expect(operatorToRemember(preview({ unresolved: [unresolvedOperator] }), "op-1")).toEqual({ supplierText: "Easyjet Holidays Limited", tourOperatorId: "op-1" });
  });
  it("remembers the new choice when the staff changed the operator Travana filled", () => {
    const p = preview({ form: { haysRef: "HAY-1000001", travelDate: "2027-09-11", discount: 0, serviceCharge: 0, tourOperatorId: "op-filled" } });
    expect(operatorToRemember(p, "op-2")).toEqual({ supplierText: "Easyjet Holidays Limited", tourOperatorId: "op-2" });
  });
  it("remembers nothing when the filled operator was kept", () => {
    const p = preview({ form: { haysRef: "HAY-1000001", travelDate: "2027-09-11", discount: 0, serviceCharge: 0, tourOperatorId: "op-filled" } });
    expect(operatorToRemember(p, "op-filled")).toBeNull();
  });
  it("remembers nothing when no operator was chosen, there was no fill, or iSell showed no supplier", () => {
    expect(operatorToRemember(preview({ unresolved: [unresolvedOperator] }), "")).toBeNull();
    expect(operatorToRemember(preview({ unresolved: [unresolvedOperator] }), null)).toBeNull();
    expect(operatorToRemember(null, "op-1")).toBeNull();
    expect(operatorToRemember(preview({ unresolved: [unresolvedOperator], isellSupplier: null }), "op-1")).toBeNull();
  });
});

describe("operatorsToRemember (the main operator and each hotel stay row's operator)", () => {
  const rowsPreview = (operatorId: string) =>
    preview({
      isellSupplier: "Test Cruises Ltd",
      form: { haysRef: "HAY-1000001", travelDate: "2027-05-09", discount: 0, serviceCharge: 0, tourOperatorId: "op-cruise" },
      extraRowSuppliers: [
        { bookingRef: "5550011", checkInDate: "2027-05-09", supplierText: "Emerging Travel UK Limited", operatorId },
        { bookingRef: "5550012", checkInDate: "2027-05-18", supplierText: "Emerging Travel UK Limited", operatorId },
      ],
    });
  const rows = (id: string) => [
    { bookingRef: "5550011", checkInDate: "2027-05-09", tourOperatorId: id },
    { bookingRef: "5550012", checkInDate: "2027-05-18", tourOperatorId: id },
  ];

  it("remembers the operator picked on an extra accommodation row for that row's iSell supplier, once per supplier", () => {
    expect(operatorsToRemember(rowsPreview(""), "op-cruise", rows("op-picked"))).toEqual([{ supplierText: "Emerging Travel UK Limited", tourOperatorId: "op-picked" }]);
  });
  it("remembers the main operator and a row's operator together", () => {
    const p = { ...rowsPreview(""), unresolved: [unresolvedOperator] };
    expect(operatorsToRemember(p, "op-main", rows("op-picked"))).toEqual([
      { supplierText: "Test Cruises Ltd", tourOperatorId: "op-main" },
      { supplierText: "Emerging Travel UK Limited", tourOperatorId: "op-picked" },
    ]);
  });
  it("remembers a row operator the staff changed from the filled one, not one that was kept", () => {
    expect(operatorsToRemember(rowsPreview("op-filled"), "op-cruise", rows("op-other"))).toHaveLength(1);
    expect(operatorsToRemember(rowsPreview("op-filled"), "op-cruise", rows("op-filled"))).toEqual([]);
  });
  it("nothing for a row with no operator chosen, a row that is gone, or no preview", () => {
    expect(operatorsToRemember(rowsPreview(""), "op-cruise", rows(""))).toEqual([]);
    expect(operatorsToRemember(rowsPreview(""), "op-cruise", [])).toEqual([]);
    expect(operatorsToRemember(null, "op-1", rows("op-1"))).toEqual([]);
  });
  it("finds a row again by its booking ref and check-in date (a reordered list is fine)", () => {
    expect(operatorsToRemember(rowsPreview(""), "op-cruise", [{ bookingRef: "5550012", checkInDate: "2027-05-18", tourOperatorId: "op-picked" }])).toEqual([{ supplierText: "Emerging Travel UK Limited", tourOperatorId: "op-picked" }]);
  });
});
