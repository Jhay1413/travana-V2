/**
 * One place that decides which variant of the holiday page a package type gets.
 * Matching is case-insensitive and ignores surrounding / repeated spaces.
 * Anything that is not recognised is a "package", so unknown types keep the package look.
 */
import { normaliseHolidayTypeName } from "@/lib/holiday-type-name";

export type HolidayKind = "package" | "hot-tub" | "cruise" | "hotel-only" | "flight-only";

export function holidayKind(typeName: string | null | undefined): HolidayKind {
  const name = normaliseHolidayTypeName(typeName);
  if (name === "hotel only") return "hotel-only";
  if (name === "flight only") return "flight-only";
  if (name.includes("hot tub")) return "hot-tub";
  if (name.includes("cruise")) return "cruise";
  return "package";
}

/** True for the two single-component types (Hotel Only, Flight Only). */
export function isSingleComponentKind(kind: HolidayKind): boolean {
  return kind === "hotel-only" || kind === "flight-only";
}

/** Value of the "Type" row in the compare table. */
export const KIND_COMPARE_LABEL: Record<HolidayKind, string> = {
  package: "Flights and hotel",
  "hot-tub": "Hot tub break",
  cruise: "Cruise",
  "hotel-only": "Hotel only",
  "flight-only": "Flight only",
};

/** The two rail badges: short text in the square badge, and the label that replaces the airport code in the date line. */
export function railKindLabels(kind: HolidayKind): { badge: string; line: string } | null {
  if (kind === "hotel-only") return { badge: "HOTEL", line: "Hotel only" };
  if (kind === "flight-only") return { badge: "FLIGHT", line: "Flight only" };
  return null;
}
