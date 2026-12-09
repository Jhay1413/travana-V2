import { describe, it, expect } from "vitest";
import { alreadyConvertedFromError, dealBookingBannerText, existingBookingFromError, type DealBooking } from "./deal-booking";

const BOOKING: DealBooking = { id: "b1", hays_ref: "HAY-1234567", supplier_ref: "S1", booking_status: "BOOKED", is_active: true, from_this_quote: false };

describe("dealBookingBannerText", () => {
  it("is null when the deal has no booking", () => {
    expect(dealBookingBannerText(null)).toBeNull();
    expect(dealBookingBannerText(undefined)).toBeNull();
  });

  it("names the booking reference and says a separate deal is created", () => {
    expect(dealBookingBannerText(BOOKING)).toBe(
      "This quote is part of a deal that already has a booking (HAY-1234567). Changes here do not affect that booking. Converting it will create a separate deal.",
    );
  });

  it("copes with a missing reference and with the quote that was itself converted", () => {
    expect(dealBookingBannerText({ ...BOOKING, hays_ref: " " })).toContain("(no reference)");
    const own = dealBookingBannerText({ ...BOOKING, from_this_quote: true });
    expect(own).toContain("was converted into booking HAY-1234567");
    expect(own).not.toContain("separate deal"); // no separate-deal offer for the quote that was itself converted
  });
});

describe("alreadyConvertedFromError", () => {
  it("reads the booking from a 409 QUOTE_ALREADY_CONVERTED answer", () => {
    const err = Object.assign(new Error("x"), { code: "QUOTE_ALREADY_CONVERTED", data: { existingBooking: { id: "b1", haysRef: "HAY-1" } } });
    expect(alreadyConvertedFromError(err)).toEqual({ id: "b1", haysRef: "HAY-1" });
  });
  it("is null for the separate-deal prompt and for other errors (they must never be confused)", () => {
    expect(alreadyConvertedFromError({ code: "DEAL_ALREADY_BOOKED" })).toBeNull();
    expect(existingBookingFromError({ code: "QUOTE_ALREADY_CONVERTED" })).toBeNull();
    expect(alreadyConvertedFromError(new Error("boom"))).toBeNull();
  });
});

describe("existingBookingFromError", () => {
  it("reads the interceptor's Error shape (code + data body)", () => {
    const err = Object.assign(new Error("x"), { code: "DEAL_ALREADY_BOOKED", data: { existingBooking: { haysRef: "HAY-1", status: "LOST" } } });
    expect(existingBookingFromError(err)).toEqual({ haysRef: "HAY-1", status: "LOST" });
  });

  it("reads a raw axios error", () => {
    const err = { response: { data: { code: "DEAL_ALREADY_BOOKED", existingBooking: { haysRef: "HAY-2" } } } };
    expect(existingBookingFromError(err)).toEqual({ haysRef: "HAY-2", status: null });
  });

  it("is null for any other error", () => {
    expect(existingBookingFromError(new Error("boom"))).toBeNull();
    expect(existingBookingFromError({ code: "OTHER" })).toBeNull();
    expect(existingBookingFromError(null)).toBeNull();
  });
});
