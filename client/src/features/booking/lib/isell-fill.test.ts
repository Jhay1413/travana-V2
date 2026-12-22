import { describe, expect, it } from "vitest";
import { defaultBookingFormValues, type BookingFormValues } from "@/features/booking/types";
import type { IsellPreviewForm } from "@/features/isell-import";
import { changedLabels, clearedLabels, errorFieldFor, fieldLabel, ISELL_FILL_KEYS, needsLodgeResetSkip, previewToFormValues, reapplyValues, replacedFields, withResets } from "./isell-fill";

const FORM: IsellPreviewForm = {
  haysRef: "HAY-1000001",
  supplierRef: "7770001",
  packageType: "ht-package",
  tourOperatorId: "op-1",
  travelDate: "2027-09-11",
  nights: 7,
  passengersAdults: 2,
  passengersChildren: 1,
  passengersInfants: 0,
  childAges: [11],
  accommodationId: "acc-1",
  boardBasisId: "board-1",
  roomType: "Double",
  checkInDate: "2027-09-11",
  outboundDepartAirportId: "ap-lgw",
  outboundFlightNumber: "1001",
  outboundDepartDate: "2027-09-11",
  outboundDepartTime: "06:50",
  price: 2400,
  commission: 300,
  discount: 0,
  serviceCharge: 0,
  transfers: [{ bookingRef: "T1", note: "Transfer", isIncludedInPackage: true }],
};

const blank = (over: Partial<BookingFormValues> = {}): BookingFormValues => ({ ...defaultBookingFormValues, ...over });

describe("previewToFormValues", () => {
  it("uses the form's own names and values, and turns transfers into full Extras rows", () => {
    const v = previewToFormValues(FORM);
    expect(v).toMatchObject({ haysRef: "HAY-1000001", packageType: "ht-package", tourOperatorId: "op-1", price: 2400, commission: 300, childAges: [11], outboundDepartTime: "06:50" });
    expect(v.transfers).toEqual([
      expect.objectContaining({ bookingRef: "T1", note: "Transfer", isIncludedInPackage: true, cost: 0, commission: 0, tourOperatorId: "" }),
    ]);
  });
  it("leaves out what iSell has nothing for", () => {
    const v = previewToFormValues({ haysRef: "HAY-1000001", travelDate: "2027-09-11", discount: 0, serviceCharge: 0 });
    expect(Object.keys(v).sort()).toEqual(["discount", "haysRef", "serviceCharge", "travelDate"]);
  });
  it("only ever sets keys the fill list knows", () => {
    for (const key of Object.keys(previewToFormValues(FORM))) expect(ISELL_FILL_KEYS).toContain(key);
  });
});

describe("location order (the form's pickers cascade country > destination > resort > hotel)", () => {
  it("fills location keys in cascade order, before the hotel and board", () => {
    const order = ISELL_FILL_KEYS.map(String);
    const at = (k: string) => order.indexOf(k);
    expect(at("country")).toBeLessThan(at("destination"));
    expect(at("destination")).toBeLessThan(at("resort"));
    expect(at("resort")).toBeLessThan(at("accommodationId"));
    expect(at("accommodationId")).toBeLessThan(at("boardBasisId"));
  });
  it("passes the location through and counts a staff-chosen resort as replaced", () => {
    const incoming = previewToFormValues({ ...FORM, country: "c-1", destination: "d-1", resort: "r-1" });
    expect(incoming).toMatchObject({ country: "c-1", destination: "d-1", resort: "r-1" });
    expect(replacedFields(blank({ resort: "r-9" }), incoming, { isExisting: false })).toContain("resort");
    expect(changedLabels(["country", "destination", "resort"])).toEqual(["Country", "Destination", "Resort"]);
  });
});

describe("replacedFields", () => {
  const incoming = previewToFormValues(FORM);
  it("asks about nothing on a fresh form (defaults and empty fields are not the staff's values)", () => {
    expect(replacedFields(blank({ haysRef: "HAY-1000001", packageType: "ht-other" }), incoming, { isExisting: false })).toEqual([]);
  });
  it("lists the staff's own values that iSell would change", () => {
    const current = blank({ haysRef: "HAY-1000001", price: 1999, nights: 10, accommodationId: "acc-9", outboundFlightNumber: "9" });
    expect(replacedFields(current, incoming, { isExisting: false })).toEqual(["nights", "accommodationId", "outboundFlightNumber", "price"]);
  });
  it("does not list a value that already equals iSell's", () => {
    expect(replacedFields(blank({ price: 2400, tourOperatorId: "op-1" }), incoming, { isExisting: false })).toEqual([]);
  });
  it("counts the holiday type only on a saved booking", () => {
    const current = blank({ packageType: "ht-other" });
    expect(replacedFields(current, incoming, { isExisting: false })).not.toContain("packageType");
    expect(replacedFields(current, incoming, { isExisting: true })).toContain("packageType");
  });
  it("never counts the HAY itself, nor a field iSell leaves alone", () => {
    expect(replacedFields(blank({ haysRef: "HAY-9999999", cruiseLine: "X" }), incoming, { isExisting: true })).toEqual([]);
  });
  it("a staff-entered discount that iSell sets back to 0 is listed", () => {
    expect(replacedFields(blank({ discount: 50 }), incoming, { isExisting: false })).toEqual(["discount"]);
  });
});

describe("changedLabels", () => {
  it("names each group once, flights together", () => {
    expect(changedLabels(["price", "outboundDepartDate", "inboundFlightNumber", "passengersAdults", "passengersChildren", "accommodationId"])).toEqual(["Price", "Flights", "Travellers", "Hotel"]);
  });
});

describe("errorFieldFor / fieldLabel", () => {
  it("highlights the field itself, the party for child ages, and nothing for flight legs or unread parts", () => {
    expect(errorFieldFor("tourOperatorId")).toBe("tourOperatorId");
    expect(errorFieldFor("outboundArriveAirportId")).toBe("outboundArriveAirportId");
    expect(errorFieldFor("childAges")).toBe("passengersChildren");
    expect(errorFieldFor("elements")).toBeNull();
    expect(errorFieldFor("inboundConnectingLegs")).toBeNull();
  });
  it("gives plain labels", () => {
    expect(fieldLabel("tourOperatorId")).toBe("Tour operator");
    expect(fieldLabel("outboundArriveAirportId")).toBe("Outbound flight airport");
    expect(fieldLabel("inboundDepartAirportId")).toBe("Inbound flight airport");
    expect(fieldLabel("outboundConnectingLegs")).toBe("Flights");
  });
});

describe("reapplyValues", () => {
  it("keeps only the flight dates and times (commission is protected by the commission mark)", () => {
    expect(reapplyValues(previewToFormValues(FORM))).toEqual({ outboundDepartDate: "2027-09-11", outboundDepartTime: "06:50" });
  });
});

describe("cruise and hot tub fill", () => {
  const CRUISE_FORM: IsellPreviewForm = {
    haysRef: "HAY-1000001",
    travelDate: "2027-05-09",
    discount: 0,
    serviceCharge: 0,
    packageType: "ht-cruise",
    cruiseTitle: "7 Night Test Islands Cruise",
    cruiseLine: "Test Cruise Line",
    shipName: "Test Voyager of the Seas",
    cruiseDate: "2027-05-11",
    cabinType: "Test Balcony Stateroom (grade 1B)",
    cabinNumber: "9999",
    embarkation: "Test Port",
    debarkation: "Test Port",
    cruiseOnly: true,
    preCruiseStay: 2,
    postCruiseStay: 2,
    cruiseItinerary: [{ day: 1, description: "Test Port", subDescription: "" }],
    extraAccommodations: [
      { bookingRef: "5550011", tourOperatorId: "", accommodationId: "acc-pre", boardBasisId: "", roomType: "Double", checkInDate: "2027-05-09", checkInTime: "15:00", noOfNights: 2, cost: 0, commission: 0, isIncludedInPackage: true, cruiseStay: "pre" },
    ],
  };

  it("passes every cruise field through to the form's own names, including the stay rows with their pre/post marker", () => {
    const v = previewToFormValues(CRUISE_FORM);
    expect(v).toMatchObject({ cruiseLine: "Test Cruise Line", shipName: "Test Voyager of the Seas", cruiseDate: "2027-05-11", cabinNumber: "9999", cruiseOnly: true, preCruiseStay: 2, postCruiseStay: 2 });
    expect(v.extraAccommodations?.[0]).toMatchObject({ cruiseStay: "pre", cost: 0, commission: 0, isIncludedInPackage: true });
    for (const key of Object.keys(v)) expect(ISELL_FILL_KEYS).toContain(key);
  });

  it("fills in an order the form's pickers and stay hook can take: holiday type, then line > ship > date, the stay nights, then the stay rows", () => {
    const at = (k: string) => ISELL_FILL_KEYS.map(String).indexOf(k);
    expect(at("packageType")).toBe(0);
    expect(at("cruiseLine")).toBeLessThan(at("shipName"));
    expect(at("shipName")).toBeLessThan(at("cruiseDate"));
    expect(at("cruiseDate")).toBeLessThan(at("preCruiseStay"));
    expect(at("preCruiseStay")).toBeLessThan(at("extraAccommodations"));
    expect(at("parkId")).toBeLessThan(at("lodgeId"));
  });

  it("sets the stay rows again after the stay hook has reset their check-in dates to the cruise date", () => {
    expect(Object.keys(reapplyValues(previewToFormValues(CRUISE_FORM)))).toEqual(["extraAccommodations"]);
  });

  it("skips the form's lodge reset once, and only when the park really changes", () => {
    expect(needsLodgeResetSkip("", { parkId: "p-1", lodgeId: "l-1" })).toBe(true);
    expect(needsLodgeResetSkip(undefined, { parkId: "p-1" })).toBe(true);
    expect(needsLodgeResetSkip("p-1", { parkId: "p-1", lodgeId: "l-1" })).toBe(false);
    expect(needsLodgeResetSkip("p-0", { lodgeId: "l-1" })).toBe(false);
  });

  it("a staff-chosen park or lodge is replaced only after the question; the lodge field is highlighted for a pick", () => {
    const incoming = previewToFormValues({ haysRef: "HAY-1000001", travelDate: "2027-06-14", discount: 0, serviceCharge: 0, parkId: "p-1", lodgeId: "l-1" });
    expect(replacedFields(blank({ lodgeId: "l-9" }), incoming, { isExisting: false })).toEqual(["lodgeId"]);
    expect(errorFieldFor("lodgeId")).toBe("lodgeId");
    expect(errorFieldFor("cruiseLine")).toBe("cruiseLine");
    expect(errorFieldFor("extraAccommodations")).toBeNull();
    expect(fieldLabel("lodgeId")).toBe("Lodge");
    expect(changedLabels(["cruiseLine", "shipName", "preCruiseStay", "extraAccommodations"])).toEqual(["Cruise line", "Ship", "Hotel stays"]);
  });
});

describe("withResets (a second fill keeps nothing of the first)", () => {
  it("resets every iSell-owned field the new booking has nothing for, to the form's defaults, and keeps what iSell gave", () => {
    const incoming = previewToFormValues({ haysRef: "HAY-1000001", travelDate: "2027-06-14", discount: 0, serviceCharge: 0, packageType: "ht-hottub", lodgeId: "l-1", parkId: "p-1", nights: 4 });
    const { values, resetKeys } = withResets(incoming);
    expect(values).toMatchObject({ lodgeId: "l-1", parkId: "p-1", nights: 4, tourOperatorId: "", accommodationId: "", boardBasisId: "", country: "", destination: "", resort: "", outboundFlightNumber: "", price: 0, commission: 0 });
    expect(resetKeys).toEqual(expect.arrayContaining(["tourOperatorId", "accommodationId", "boardBasisId"]));
    expect(resetKeys).not.toContain("lodgeId");
  });
  it("never clears the HAY, the dates it always sets, the holiday type, or the extras lists", () => {
    const { values, resetKeys } = withResets({});
    for (const key of ["haysRef", "travelDate", "discount", "serviceCharge", "packageType", "transfers", "extraAccommodations"] as const) {
      expect(resetKeys).not.toContain(key);
      expect(values[key]).toBeUndefined();
    }
  });
  it("lists only the staff's own values among what is cleared (for the confirm dialog)", () => {
    const { resetKeys } = withResets({});
    expect(clearedLabels(blank({ tourOperatorId: "op-9", accommodationId: "" }), resetKeys, false)).toEqual(["Tour operator"]);
    expect(clearedLabels(blank({}), resetKeys, false)).toEqual([]);
  });
  it("a changed operator or hotel from the first fill is a staff value to confirm before it is cleared", () => {
    const { values } = withResets(previewToFormValues({ haysRef: "HAY-1000001", travelDate: "2027-06-14", discount: 0, serviceCharge: 0 }));
    expect(replacedFields(blank({ tourOperatorId: "op-9", boardBasisId: "b-9" }), values, { isExisting: false })).toEqual(["tourOperatorId", "boardBasisId"]);
  });
});
