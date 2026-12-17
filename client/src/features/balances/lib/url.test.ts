import { describe, expect, it } from "vitest";
import { balanceDrawerHref, bookingFromSearch, searchWithBooking } from "./url";

const ID = "5b9d7c1e-6f0a-4c3e-8d2b-1a2b3c4d5e6f";

describe("bookingFromSearch", () => {
  it("reads the booking id, with or without the question mark", () => {
    expect(bookingFromSearch(`booking=${ID}`)).toBe(ID);
    expect(bookingFromSearch(`?booking=${ID}`)).toBe(ID);
    expect(bookingFromSearch(`branchId=x&booking=${ID}`)).toBe(ID);
  });

  it("ignores anything that is not an id", () => {
    expect(bookingFromSearch("")).toBeNull();
    expect(bookingFromSearch("booking=nope")).toBeNull();
    expect(bookingFromSearch("booking=")).toBeNull();
  });
});

describe("searchWithBooking", () => {
  it("sets the booking and keeps the shop", () => {
    expect(searchWithBooking("?branchId=b1", ID)).toBe(`?branchId=b1&booking=${ID}`);
    expect(searchWithBooking("", ID)).toBe(`?booking=${ID}`);
  });

  it("removes it, leaving nothing when it was the only parameter", () => {
    expect(searchWithBooking(`?booking=${ID}`, null)).toBe("");
    expect(searchWithBooking(`?branchId=b1&booking=${ID}`, null)).toBe("?branchId=b1");
  });
});

describe("balanceDrawerHref", () => {
  it("links to the drawer on the Balances page", () => {
    expect(balanceDrawerHref(ID)).toBe(`/agency/balances?booking=${ID}`);
  });
});
