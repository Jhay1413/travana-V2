import { describe, it, expect } from "vitest";
import { clientChecklistsValidator, setPassengersValidator, stepActionValidator } from "./booking-checklist.validator";

const ID = "3f6c9a52-1d2b-4e8f-9a41-0b7c5d6e8f10";
const ID2 = "4f6c9a52-1d2b-4e8f-9a41-0b7c5d6e8f11";

describe("clientChecklistsValidator", () => {
  it("needs a uuid client id", () => {
    expect(clientChecklistsValidator.safeParse({ params: { clientId: ID } }).success).toBe(true);
    expect(clientChecklistsValidator.safeParse({ params: { clientId: "nope" } }).success).toBe(false);
  });
});

describe("setPassengersValidator", () => {
  const parse = (body: unknown, bookingId = ID) => setPassengersValidator.safeParse({ params: { bookingId }, body });
  it("accepts a list of uuids, the lead alias, or null (everyone)", () => {
    expect(parse({ passengerIds: [ID, ID2] }).success).toBe(true);
    expect(parse({ passengerIds: ["lead", ID] }).success).toBe(true);
    expect(parse({ passengerIds: null }).success).toBe(true);
  });
  it("refuses an empty list, a bad id, a missing field, extra keys and a bad booking id", () => {
    expect(parse({ passengerIds: [] }).success).toBe(false);
    expect(parse({ passengerIds: ["x"] }).success).toBe(false);
    expect(parse({}).success).toBe(false);
    expect(parse({ passengerIds: null, extra: 1 }).success).toBe(false);
    expect(parse({ passengerIds: null }, "nope").success).toBe(false);
  });
});

describe("stepActionValidator", () => {
  const parse = (body: unknown) => stepActionValidator.safeParse({ params: { bookingId: ID }, body });
  it.each([
    [{ action: "markCheckedIn" }],
    [{ action: "undoCheckIn" }],
    [{ action: "setPickUp", method: "in_shop" }],
    [{ action: "setPickUp", method: "emailed" }],
    [{ action: "setPickUp", method: "posted" }],
    [{ action: "undoPickUp" }],
    [{ action: "complete" }],
    [{ action: "reopen" }],
    [{ action: "undoManual", step: "passportInfo" }],
    [{ action: "undoManual", step: "ticketsInHouse" }],
  ])("accepts %j", (body) => {
    expect(parse(body).success).toBe(true);
  });
  it.each([
    [{ action: "setPickUp" }],
    [{ action: "setPickUp", method: "carrier-pigeon" }],
    [{ action: "undoManual", step: "checkIn" }],
    [{ action: "complete", extra: true }],
    [{ action: "explode" }],
    [{}],
  ])("refuses %j", (body) => {
    expect(parse(body).success).toBe(false);
  });
});
