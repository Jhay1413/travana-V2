// Maps a stored client_files.category to a booking document section, and back. Pure; shared by server and client.
import type { BookingDocSection } from "./booking-checklist";

export type UploadableBookingDocSection = Exclude<BookingDocSection, "other">;

/** Canonical stored category per uploadable section. */
export const SECTION_CATEGORY: Record<UploadableBookingDocSection, string> = {
  confirmation: "Booking confirmation",
  tickets: "Tickets",
  boarding: "Boarding passes",
  vouchers: "Hotel vouchers",
};

/** Display order of the sections; "other" only shows when it has files. */
export const BOOKING_DOC_SECTIONS: readonly BookingDocSection[] = ["confirmation", "tickets", "boarding", "vouchers", "other"];

export const SECTION_LABEL: Record<BookingDocSection, string> = {
  confirmation: "Booking confirmation",
  tickets: "Tickets",
  boarding: "Boarding passes",
  vouchers: "Hotel vouchers",
  other: "Other documents",
};

export function isUploadableSection(value: unknown): value is UploadableBookingDocSection {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SECTION_CATEGORY, value);
}

/** The section a stored category belongs to (trimmed, case-insensitive); anything else, including null, is "other". */
export function sectionForCategory(category: string | null | undefined): BookingDocSection {
  const wanted = (category ?? "").trim().toLowerCase();
  if (!wanted) return "other";
  for (const section of Object.keys(SECTION_CATEGORY) as UploadableBookingDocSection[]) {
    if (SECTION_CATEGORY[section].toLowerCase() === wanted) return section;
  }
  return "other";
}

/** The category to store for a section. "other" has no canonical category: it clears it (null). */
export function categoryForSection(section: BookingDocSection): string | null {
  return section === "other" ? null : SECTION_CATEGORY[section];
}
