import type { ImportValidation, ImportValidationIssue } from "@/features/quote/api/use-page-capture-import";

// Money fields the API will never auto-fill when an issue on them is an
// `error` — the agent types the number instead of trusting one that failed
// validation (EXTRACTION_STATUS.md §2, "Validation blocking" decision).
export const MONEY_FIELDS = ["sales_price", "price_per_person"] as const;
export type MoneyField = (typeof MONEY_FIELDS)[number];

function isMoneyField(field: string | undefined): field is MoneyField {
  return !!field && (MONEY_FIELDS as readonly string[]).includes(field);
}

// Errors that mean "the two prices disagree", not "there is no price". The
// extracted number still fills the form for these — the agent sees the error
// in the import panel and corrects it there (stakeholder decision, 19 Nov 2026).
const FILL_ANYWAY_CODES: readonly string[] = ["PRICE_PARTY_MISMATCH", "PRICE_BELOW_PER_PERSON"];

// Which raw scraped keys does a money field's server-side name correspond to
// on the quote object handed to the form importer? Both are read verbatim
// from `ScrapedQuoteJson` (server/v2/modules/scraper/extraction/extraction.validate.ts),
// so the key on `quote` is the same string as `issue.field`.
export function getMoneyFieldsNeedingAttention(validation: ImportValidation | undefined): Set<MoneyField> {
  const needsAttention = new Set<MoneyField>();
  if (!validation) return needsAttention;
  for (const issue of validation.issues) {
    if (issue.level === "error" && isMoneyField(issue.field) && !FILL_ANYWAY_CODES.includes(issue.code)) {
      needsAttention.add(issue.field);
    }
  }
  return needsAttention;
}

// Removes money fields that failed validation from the quote payload before
// it reaches the form importer, so they're left blank rather than populated
// with a value that might be wrong. Everything else (including fields with
// only a WARNING, and prices that merely disagree with each other — see
// FILL_ANYWAY_CODES) still auto-fills.
export function withMoneyFieldsQuarantined(
  quote: Record<string, unknown>,
  validation: ImportValidation | undefined,
): Record<string, unknown> {
  const needsAttention = getMoneyFieldsNeedingAttention(validation);
  if (needsAttention.size === 0) return quote;
  const sanitized = { ...quote };
  for (const field of needsAttention) delete sanitized[field];
  return sanitized;
}

// Human labels for the field names the validator names — falls back to the
// raw field string for anything not in this list (e.g. `flights[0].foo`),
// so a new server-side code naming a field we haven't labelled yet still
// renders something readable rather than nothing.
const FIELD_LABELS: Record<string, string> = {
  sales_price: "Sales price",
  price_per_person: "Price per person",
  travel_date: "Travel date",
  no_of_nights: "Nights",
  itinerary: "Itinerary",
  ship_name: "Ship name",
  accommodation: "Accommodation",
  quote_title: "Quote title",
  cruise_title: "Cruise title",
  cruise_date: "Cruise date",
  board_basis: "Board basis",
  room_type: "Room type",
  departure_airport_name: "Departure airport",
  departure_airport: "Departure airport",
  arrival_airport_name: "Arrival airport",
  country: "Country",
  destination: "Destination",
  resort: "Resort",
  cruise_line: "Cruise line",
  cabin_type: "Cabin type",
  embarkation: "Embarkation port",
  debarkation: "Disembarkation port",
};

export function fieldLabel(field: string | undefined): string | undefined {
  if (!field) return undefined;
  return FIELD_LABELS[field] ?? field;
}

// Labels for the fields the server's AI fallback filled, for the "check before
// saving" notice. When both travel_date and cruise_date are listed they show
// as one date label; names that share a label (e.g. the two departure-airport
// keys) are listed once.
export function aiFilledLabels(aiFilled: readonly string[] | null | undefined): string[] {
  if (!aiFilled) return [];
  const names = aiFilled.includes("travel_date") ? aiFilled.filter((n) => n !== "cruise_date") : aiFilled;
  const labels: string[] = [];
  for (const name of names) {
    const label = fieldLabel(name) ?? name;
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}

// Copy written from the agent's side of the screen — what's wrong and what to
// do about it — rather than the raw code. Codes not listed here (a
// server-side addition the client doesn't know about yet) fall back to the
// issue's own message, so an unrecognised code still renders something
// useful instead of nothing.
const ISSUE_COPY: Record<string, string> = {
  PRICE_ZERO: "The price didn't extract — the capture may have been taken before the page finished loading. Re-capture, or enter the price manually.",
  PRICE_PARTY_MISMATCH: "The total price doesn't match price-per-person × travellers (adults + children) — one of the two extracted wrong (this is the bug where a per-person fare gets recorded as the total). The extracted price has been filled in — check both and correct the total if it's wrong.",
  PRICE_BELOW_PER_PERSON: "The total price is lower than the per-person price, which can't be right. The extracted price has been filled in — check both and correct the total if it's wrong.",
  DATE_NOT_ISO: "The date didn't come through in a format we could read. Enter it manually.",
  DATE_OUT_OF_RANGE: "This date falls outside a plausible booking window — the extraction likely grabbed the wrong text. Check and correct it.",
  NIGHTS_ITINERARY_MISMATCH: "The number of nights doesn't match the day-by-day itinerary on the page. Check the nights against the itinerary.",
  NIGHTS_SOURCE_CONFLICT: "Two different parts of the page disagree on how many nights this is. Check and correct it.",
  FIELD_LOOKS_LIKE_PROSE: "This field pulled in what reads like marketing text, not a name — it may have grabbed the wrong part of the page. Check and correct it.",
  SPEC_COVERAGE_LOW: "Most of this supplier's fields came back empty — its extraction rules may be out of date. Check the whole form before saving, and flag this supplier for review.",
  CAPTURE_INCOMPLETE: "The capture looks incomplete — it may have been taken before the page finished loading. Re-capture with the deal fully loaded (and any details panel or drawer open), or fill in the missing fields manually.",
  CRUISE_ITINERARY_MISSING: "This looks like a cruise with a day-by-day itinerary, but none came through — it's usually hidden behind a collapsed panel or drawer. Re-capture with that panel open.",
};

export interface ImportIssueDisplay {
  level: ImportValidationIssue["level"];
  fieldLabel?: string;
  text: string;
}

export function describeImportIssue(issue: ImportValidationIssue): ImportIssueDisplay {
  return {
    level: issue.level,
    fieldLabel: fieldLabel(issue.field),
    text: ISSUE_COPY[issue.code] ?? issue.message,
  };
}

// Only real errors are shown to the agent. Warnings are dropped entirely —
// they never render anywhere (stakeholder decision, Nov 2026).
export function getImportErrors(validation: ImportValidation | null | undefined): ImportIssueDisplay[] {
  if (!validation) return [];
  return validation.issues.filter((i) => i.level === "error").map(describeImportIssue);
}

export function hasImportErrors(validation: ImportValidation | null | undefined): boolean {
  return getImportErrors(validation).length > 0;
}

// The import panel shows when there are errors OR the AI filled something.
export function hasImportPanel(
  validation: ImportValidation | null | undefined,
  aiFilled: readonly string[] | null | undefined,
): boolean {
  return hasImportErrors(validation) || aiFilledLabels(aiFilled).length > 0;
}
