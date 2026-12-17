// Holiday kinds of the quote form, derived from the holiday-type lookup name. Pure and shared by the client
// form and the server (the community "Add to social posts" copy builds payloads the same way).

export type QuoteHolidayKind = "package" | "hot-tub" | "cruise" | "hotel-only" | "flight-only";

/**
 * One normaliser for holiday type names: trimmed, lower-cased, with runs of whitespace collapsed to one
 * space.
 */
export function normaliseHolidayTypeName(name: string | null | undefined): string {
  return (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** The package type is matched by its lookup name (same names the form already uses). */
export function holidayKindFromName(name: string | undefined | null): QuoteHolidayKind {
  if (name === "Hot Tub Break") return "hot-tub";
  if (name === "Cruise Package") return "cruise";
  const normalised = normaliseHolidayTypeName(name);
  if (normalised === "hotel only") return "hotel-only";
  if (normalised === "flight only") return "flight-only";
  return "package";
}
