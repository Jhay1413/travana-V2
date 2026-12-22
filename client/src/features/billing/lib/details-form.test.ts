import { describe, it, expect } from "vitest";
import { validateDetailsForm, type DetailsFormValues } from "./details-form";

const valid: DetailsFormValues = {
  companyName: " Tina Ltd ", addressLine1: "1 High Street", addressLine2: "", city: "Leeds", postalCode: "LS1 1AA", country: "GB",
  vatNumber: "gb 123 456 789", invoiceEmails: "a@x.test, b@x.test", poNumber: "",
};

describe("validateDetailsForm", () => {
  it("turns a good form into the request body: trimmed, VAT tidied, blanks as null, emails split", () => {
    expect(validateDetailsForm(valid)).toEqual({
      ok: true,
      input: {
        companyName: "Tina Ltd", addressLine1: "1 High Street", addressLine2: null, city: "Leeds", postalCode: "LS1 1AA", country: "GB",
        vatNumber: "GB123456789", invoiceEmails: ["a@x.test", "b@x.test"], poNumber: null,
      },
    });
  });

  it("an empty VAT number is fine (not everyone is registered)", () => {
    const result = validateDetailsForm({ ...valid, vatNumber: "  " });
    expect(result.ok && result.input.vatNumber).toBeNull();
  });

  it("reports the first missing required field", () => {
    expect(validateDetailsForm({ ...valid, companyName: " " })).toEqual({ ok: false, message: "Enter your company name." });
    expect(validateDetailsForm({ ...valid, addressLine1: "", city: "" })).toEqual({ ok: false, message: "Enter the first line of your address." });
    expect(validateDetailsForm({ ...valid, postalCode: "" })).toEqual({ ok: false, message: "Enter your postcode." });
  });

  it("needs one to five valid email addresses, split on commas, semicolons or new lines", () => {
    expect(validateDetailsForm({ ...valid, invoiceEmails: "" })).toEqual({ ok: false, message: "Enter at least one invoice email address." });
    expect(validateDetailsForm({ ...valid, invoiceEmails: "a@x.test; b@x.test" }).ok).toBe(true);
    expect(validateDetailsForm({ ...valid, invoiceEmails: "a@x.test, nope" })).toEqual({ ok: false, message: "“nope” isn’t a valid email address." });
    expect(validateDetailsForm({ ...valid, invoiceEmails: "a@x.test,b@x.test,c@x.test,d@x.test,e@x.test,f@x.test" })).toEqual({ ok: false, message: "Use at most 5 invoice email addresses." });
  });

  it("a UK VAT number must be GB with 9 or 12 digits", () => {
    expect(validateDetailsForm({ ...valid, vatNumber: "12345" })).toEqual({ ok: false, message: "A UK VAT number is GB followed by 9 or 12 digits." });
    expect(validateDetailsForm({ ...valid, vatNumber: "GB123456789012" }).ok).toBe(true);
  });
});
