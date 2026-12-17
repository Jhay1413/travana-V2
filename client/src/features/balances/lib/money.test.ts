import { describe, expect, it } from "vitest";
import { MAX_PENCE, amountProblem, formatPence, parseAmountToPence, penceToInput } from "./money";

describe("formatPence", () => {
  it("shows whole pounds without pence and the rest with two digits", () => {
    expect(formatPence(123400)).toBe("£1,234");
    expect(formatPence(123450)).toBe("£1,234.50");
    expect(formatPence(5)).toBe("£0.05");
    expect(formatPence(0)).toBe("£0");
    expect(formatPence(100)).toBe("£1");
    expect(formatPence(99_999_999)).toBe("£999,999.99");
  });

  it("keeps the sign on a negative amount", () => {
    expect(formatPence(-250)).toBe("-£2.50");
  });
});

describe("penceToInput", () => {
  it("fills the amount box without a symbol or commas", () => {
    expect(penceToInput(123450)).toBe("1234.50");
    expect(penceToInput(25000)).toBe("250");
    expect(penceToInput(7)).toBe("0.07");
    expect(penceToInput(-5)).toBe("0");
  });
});

describe("parseAmountToPence", () => {
  it("reads pounds with a symbol, commas and spaces", () => {
    expect(parseAmountToPence("£1,234.50")).toEqual({ ok: true, pence: 123450 });
    expect(parseAmountToPence(" 250 ")).toEqual({ ok: true, pence: 25000 });
    expect(parseAmountToPence(".5")).toEqual({ ok: true, pence: 50 });
    expect(parseAmountToPence("12.")).toEqual({ ok: true, pence: 1200 });
    expect(parseAmountToPence("0.05")).toEqual({ ok: true, pence: 5 });
  });

  it("is exact for amounts that floating point gets wrong", () => {
    expect(parseAmountToPence("19.99")).toEqual({ ok: true, pence: 1999 });
    expect(parseAmountToPence("1.1")).toEqual({ ok: true, pence: 110 });
  });

  it("refuses nothing, zero and text", () => {
    for (const text of ["", " ", ".", "0", "0.00", "abc", "1.2.3", "-5"]) {
      expect(parseAmountToPence(text), text).toEqual({ ok: false, error: "Enter an amount of at least 1p, in pounds and pence." });
    }
  });

  it("refuses more than two decimals", () => {
    expect(parseAmountToPence("12.345")).toEqual({ ok: false, error: "Enter an amount of at least 1p, in pounds and pence." });
  });

  it("refuses more than the server accepts", () => {
    expect(parseAmountToPence("999999.99")).toEqual({ ok: true, pence: MAX_PENCE });
    expect(parseAmountToPence("1000000")).toEqual({ ok: false, error: "That amount is too large." });
  });
});

describe("amountProblem", () => {
  it("passes an amount up to what is still to pay", () => {
    expect(amountProblem(parseAmountToPence("1400"), 140000)).toBeNull();
  });

  it("says how much is still to pay when the amount is more", () => {
    expect(amountProblem(parseAmountToPence("1400.01"), 140000)).toBe("That is more than the £1,400 still to pay.");
  });

  it("passes on a parse problem", () => {
    expect(amountProblem(parseAmountToPence("0"), 140000)).toBe("Enter an amount of at least 1p, in pounds and pence.");
  });
});
