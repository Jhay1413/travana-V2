import { describe, expect, it } from "vitest";
import { alreadyInTravanaNotice, fillButtonState, fillSummaryLine, previewFailureMessage } from "./fill-from-isell";

const READY = { visible: true, block: null };

describe("fillButtonState", () => {
  it("is hidden while loading, and when iSell is off for the agency", () => {
    expect(fillButtonState(undefined, "HAY-1234567", false)).toEqual({ show: false });
    expect(fillButtonState({ visible: false, block: { code: "ISELL_OFF", message: "off" } }, "HAY-1234567", false)).toEqual({ show: false });
  });
  it("is disabled with the reason when iSell is not ready", () => {
    const block = { code: "ISELL_LOGIN_NEEDED", message: "Add your iSell login first" };
    expect(fillButtonState({ visible: true, block }, "HAY-1234567", false)).toEqual({ show: true, disabled: true, reason: "Add your iSell login first" });
  });
  it("is disabled until the HAY looks valid (any case, 7 or 8 digits), and while reading", () => {
    for (const hay of ["", "HAY-12", "ABC-1234567", "HAY-123456789"]) expect(fillButtonState(READY, hay, false)).toMatchObject({ show: true, disabled: true });
    for (const hay of ["HAY-1234567", "hay 12345678", " hay1234567 "]) expect(fillButtonState(READY, hay, false)).toEqual({ show: true, disabled: false, reason: null });
    expect(fillButtonState(READY, "HAY-1234567", true)).toMatchObject({ disabled: true });
  });
});

describe("previewFailureMessage", () => {
  it("uses the import message for a known code, including no_access", () => {
    expect(previewFailureMessage({ code: "ISELL_NO_ACCESS" })).toBe("iSell says your login may not open this booking. It may belong to another branch or agency.");
    expect(previewFailureMessage({ code: "ISELL_BOOKING_CANCELLED" })).toBe("This booking is cancelled in iSell, so it was not imported.");
  });
  it("falls back to the server's own message, then a plain one", () => {
    expect(previewFailureMessage({ code: "OTHER", data: { message: "Too many reads in a short time." } })).toBe("Too many reads in a short time.");
    expect(previewFailureMessage(undefined)).toBe("Travana could not read this booking from iSell. Try again, or contact support if it keeps happening.");
  });
});

describe("fillSummaryLine", () => {
  it("counts the things to check", () => {
    expect(fillSummaryLine(0)).toBe("Filled from iSell · nothing to check");
    expect(fillSummaryLine(1)).toBe("Filled from iSell · 1 thing to check");
    expect(fillSummaryLine(2)).toBe("Filled from iSell · 2 things to check");
  });
});

describe("alreadyInTravanaNotice", () => {
  it("is null when the HAY is new", () => expect(alreadyInTravanaNotice(null)).toBeNull());
  it("links only a booking the caller can open", () => {
    expect(alreadyInTravanaNotice({ bookingId: "bk-1" })).toEqual({ text: "This HAY is already in Travana.", bookingId: "bk-1" });
    expect(alreadyInTravanaNotice({ shopName: "Shop X" })).toEqual({ text: "Already in Travana (Shop X)", bookingId: null });
    expect(alreadyInTravanaNotice({})).toEqual({ text: "Already in Travana", bookingId: null });
  });
});
