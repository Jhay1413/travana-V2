/**
 * Rules for the billing details an agency prints on its invoices, shared by the server (validator + service) and the
 * Billing page so both say the same thing. Deliberately loose: Stripe is the final judge of a tax number.
 */

/** UK VAT: "GB" and 9 or 12 digits (spaces allowed anywhere, any case). */
export const UK_VAT_PATTERN = /^GB(\d{9}|\d{12})$/;

/** The number as stored and sent to Stripe: no spaces, upper case. */
export function normalizeVatNumber(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function isValidUkVatNumber(value: string): boolean {
  return UK_VAT_PATTERN.test(normalizeVatNumber(value));
}

export const MAX_INVOICE_EMAILS = 5;

/** "a@x.com, b@y.com" -> ["a@x.com", "b@y.com"]; commas, semicolons and line breaks all separate. */
export function parseInvoiceEmails(text: string): string[] {
  return text
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter((part) => part !== "");
}
