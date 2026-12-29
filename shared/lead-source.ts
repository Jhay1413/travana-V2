/**
 * Where a deal came from: the one list behind the `lead_source_enum` column and every screen that names it.
 * Append new values at the END only, so the database enum change stays append-only.
 */
export const LEAD_SOURCES = ["SHOP", "FACEBOOK", "WHATSAPP", "INSTAGRAM", "PHONE_ENQUIRY", "PRICE_MATCH"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  SHOP: "Shop",
  FACEBOOK: "Facebook",
  WHATSAPP: "WhatsApp",
  INSTAGRAM: "Instagram",
  PHONE_ENQUIRY: "Phone enquiry",
  PRICE_MATCH: "Price match",
};

/** The compact wording used where space is tight (report filter, trip explorer, agent brief). */
export const LEAD_SOURCE_SHORT_LABELS: Record<LeadSource, string> = {
  ...LEAD_SOURCE_LABELS,
  PHONE_ENQUIRY: "Phone",
};

/** The words for a stored value; null when there is none or it is not a known source, so each screen keeps its own fallback. */
export function leadSourceLabel(value: string | null | undefined, labels: Record<LeadSource, string> = LEAD_SOURCE_LABELS): string | null {
  const source = LEAD_SOURCES.find((s) => s === value);
  return source ? labels[source] : null;
}
