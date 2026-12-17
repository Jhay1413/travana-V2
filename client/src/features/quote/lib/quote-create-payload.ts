// Builds the create-quote payload from the quote form values. The implementation lives in shared/ so the
// server builds the identical payload; this file keeps the existing client import path.
export { buildQuotePayload } from "@shared/quote-form/quote-create-payload";
export type { QuotePayload } from "@shared/quote-form/quote-create-payload";
