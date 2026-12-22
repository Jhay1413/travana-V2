import type { LodgeCandidateRow, LodgeLookup } from "./isell-import.types";

// Pure matching of an iSell "hotel" against Travana's lodge catalogue (hot tub breaks). Nothing is ever created: a lodge is
// found by NAME (the hotel's Accommodation Name, or its Room Type) and the PLACE (iSell's Resort inside the lodge's park name,
// location, city or county). Duplicate catalogue rows of one lodge (same code, one written "Ref: LP27928") count as one lodge.

const squash = (text: string | null | undefined): string => (text ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** "Ref: LP27928" and "LP27928" and "lp 27928" are one code. */
export function lodgeCodeKey(code: string | null | undefined): string {
  return squash(code).replace(/^ref\s*:?\s*/, "").replace(/\s+/g, "");
}

const hasRefPrefix = (code: string | null | undefined): boolean => /^\s*ref\s*:/i.test(code ?? "");

/** The names to look for, in order: the accommodation name, then the room type (when it differs). */
export function lodgeNameCandidates(hotelName: string | null, roomType: string | null): string[] {
  return Array.from(new Set([hotelName, roomType].map(squash).filter((n) => n !== "")));
}

function parkMentions(row: LodgeCandidateRow, resort: string): boolean {
  const needle = squash(resort);
  return [row.parkName, row.parkLocation, row.parkCity, row.parkCounty].some((field) => squash(field).includes(needle));
}

/**
 * The lodge for these catalogue rows (already filtered to the lodge's name). Needs the resort to appear in the park's name,
 * location, city or county. Rows that remain: one distinct code (after stripping "Ref:" and spaces) is one lodge, taken from the
 * row whose code has no prefix (ties: the oldest); more than one distinct code is "ambiguous" (the staff pick); none is null.
 */
export function matchLodge(rows: LodgeCandidateRow[], resort: string | null): LodgeLookup | null {
  if (rows.length === 0) return null;
  // Without iSell's resort the place cannot be checked: a name alone is never enough (the staff pick).
  if (!resort || squash(resort) === "") return null;
  const inPlace = rows.filter((r) => parkMentions(r, resort));
  if (inPlace.length === 0) return null;
  const codes = new Set(inPlace.map((r) => lodgeCodeKey(r.lodgeCode)));
  // Rows with no code at all cannot be told apart: only a single row is a match.
  if (codes.has("") ? inPlace.length > 1 : codes.size > 1) return { state: "ambiguous" };
  const ordered = [...inPlace].sort((a, b) => Number(hasRefPrefix(a.lodgeCode)) - Number(hasRefPrefix(b.lodgeCode)) || (a.createdAt?.getTime() ?? Infinity) - (b.createdAt?.getTime() ?? Infinity));
  const chosen = ordered[0];
  return { state: "matched", lodgeId: chosen.lodgeId, parkId: chosen.parkId ?? null };
}

/** Whether an operator's history says "mostly hot tub breaks": at least 3 bookings with a type and at least 80% of them hot tub. */
export function mostlyHotTub(share: { total: number; hotTub: number }): boolean {
  return share.total >= 3 && share.hotTub / share.total >= 0.8;
}
