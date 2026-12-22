import { MAX_INVOICE_EMAILS, isValidUkVatNumber, normalizeVatNumber, parseInvoiceEmails } from "@shared/billing/billing-details.rules";
import type { BillingDetailsInput } from "../types";

/** The billing details form as typed: everything is a string, the emails are one comma-separated line. */
export interface DetailsFormValues {
  companyName: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  postalCode: string;
  country: string;
  vatNumber: string;
  invoiceEmails: string;
  poNumber: string;
}

export type DetailsCheck = { ok: true; input: BillingDetailsInput } | { ok: false; message: string };

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Checks what the owner typed before it is sent (the server checks again) and turns it into the request body. The first
 * problem found is returned as a sentence the form can show.
 */
export function validateDetailsForm(form: DetailsFormValues): DetailsCheck {
  const required: [string, string][] = [
    [form.companyName, "Enter your company name."],
    [form.addressLine1, "Enter the first line of your address."],
    [form.city, "Enter your town or city."],
    [form.postalCode, "Enter your postcode."],
  ];
  for (const [value, message] of required) if (value.trim() === "") return { ok: false, message };

  const emails = parseInvoiceEmails(form.invoiceEmails);
  if (emails.length === 0) return { ok: false, message: "Enter at least one invoice email address." };
  if (emails.length > MAX_INVOICE_EMAILS) return { ok: false, message: `Use at most ${MAX_INVOICE_EMAILS} invoice email addresses.` };
  const bad = emails.find((e) => !EMAIL_SHAPE.test(e));
  if (bad) return { ok: false, message: `“${bad}” isn’t a valid email address.` };

  const vat = form.vatNumber.trim();
  if (vat !== "" && !isValidUkVatNumber(vat)) return { ok: false, message: "A UK VAT number is GB followed by 9 or 12 digits." };

  return {
    ok: true,
    input: {
      companyName: form.companyName.trim(),
      addressLine1: form.addressLine1.trim(),
      addressLine2: form.addressLine2.trim() === "" ? null : form.addressLine2.trim(),
      city: form.city.trim(),
      postalCode: form.postalCode.trim(),
      country: form.country,
      vatNumber: vat === "" ? null : normalizeVatNumber(vat),
      invoiceEmails: emails,
      poNumber: form.poNumber.trim() === "" ? null : form.poNumber.trim(),
    },
  };
}
