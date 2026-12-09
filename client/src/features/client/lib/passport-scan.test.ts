import { describe, expect, it } from "vitest";
import type { PortalPassportReadResult } from "@shared/portal-passengers";
import { EMPTY_PASSENGER_DRAFT, type PassengerDraft } from "./client-passengers";
import { PASSPORT_SCANNED_MESSAGE, applyPassportRead, isUkPassportNumber } from "./passport-scan";

const READ: PortalPassportReadResult = {
  surname: "HENDERSON",
  givenNames: "SARAH-JANE",
  nationality: "British Citizen",
  dateOfBirth: "1984-03-14",
  sex: "F",
  passportNumber: "548213907",
  dateOfIssue: "2021-08-02",
  expiryDate: "2031-08-02",
  mrzVerified: true,
};

const draft = (patch: Partial<PassengerDraft> = {}): PassengerDraft => ({ ...EMPTY_PASSENGER_DRAFT, ...patch });

describe("applyPassportRead", () => {
  it("fills every empty field for a passenger", () => {
    expect(applyPassportRead(draft(), READ, { isLead: false })).toEqual({
      title: "",
      firstName: "Sarah-Jane",
      surname: "Henderson",
      dateOfBirth: "1984-03-14",
      passportNumber: "548213907",
      passportExpiry: "2031-08-02",
      passportNonUk: false,
      nationality: "British Citizen",
      sex: "F",
      passportIssueDate: "2021-08-02",
    });
  });

  it("never overwrites a field that already has a value", () => {
    const typed = draft({ firstName: "Sally", surname: "Hendo", dateOfBirth: "1990-01-01", passportNumber: "123456789", passportExpiry: "2030-01-01", nationality: "Irish", sex: "X", passportIssueDate: "2020-01-01" });
    expect(applyPassportRead(typed, READ, { isLead: false })).toEqual(typed);
  });

  it("treats whitespace-only fields as empty", () => {
    expect(applyPassportRead(draft({ firstName: "  " }), READ, { isLead: false }).firstName).toBe("Sarah-Jane");
  });

  it("ticks Non-UK when the number is not nine digits, and upper-cases it", () => {
    const out = applyPassportRead(draft(), { ...READ, passportNumber: "ab123456" }, { isLead: false });
    expect(out.passportNonUk).toBe(true);
    expect(out.passportNumber).toBe("AB123456");
  });

  it("leaves Non-UK as it was when the number is not filled by the scan", () => {
    const out = applyPassportRead(draft({ passportNumber: "548213907", passportNonUk: false }), { ...READ, passportNumber: "XY99999" }, { isLead: false });
    expect(out.passportNonUk).toBe(false);
    expect(out.passportNumber).toBe("548213907");
  });

  it("does nothing for fields the photo did not give", () => {
    const empty: PortalPassportReadResult = { surname: null, givenNames: null, nationality: null, dateOfBirth: null, sex: null, passportNumber: null, dateOfIssue: null, expiryDate: null, mrzVerified: false };
    expect(applyPassportRead(draft(), empty, { isLead: false })).toEqual(draft());
  });

  it("for the lead fills only the passport fields, never name or date of birth", () => {
    const out = applyPassportRead(draft(), READ, { isLead: true });
    expect(out).toMatchObject({ firstName: "", surname: "", dateOfBirth: "", passportNumber: "548213907", passportExpiry: "2031-08-02", passportIssueDate: "2021-08-02", nationality: "British Citizen", sex: "F" });
  });

  it("does not change the draft it was given", () => {
    const before = draft();
    applyPassportRead(before, READ, { isLead: false });
    expect(before).toEqual(EMPTY_PASSENGER_DRAFT);
  });
});

describe("isUkPassportNumber", () => {
  it("is exactly nine digits", () => {
    expect(isUkPassportNumber("548213907")).toBe(true);
    expect(isUkPassportNumber("54821390")).toBe(false);
    expect(isUkPassportNumber("54821390A")).toBe(false);
  });
});

describe("message", () => {
  it("tells staff to check before saving", () => {
    expect(PASSPORT_SCANNED_MESSAGE).toBe("Passport read from the photo. Check the details, then save.");
  });
});
