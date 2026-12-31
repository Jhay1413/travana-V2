import type { AgencyImageSlot } from "@shared/agency-profile/agency-profile.contract";
import type { CompletenessItem } from "@shared/agency-profile/completeness";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const TOO_LARGE_MESSAGE = "That file is over 5 MB. Try a smaller one.";
export const ACCEPTED_IMAGE_TYPES = "image/png,image/svg+xml,image/jpeg,image/webp";

export interface ImageSlotSpec {
  slot: AgencyImageSlot;
  label: string;
  help: string;
  shape: "wide" | "wide-dark" | "square" | "banner";
  /** Missing ones read "Needed" rather than "Optional". */
  needed: boolean;
}

export const IMAGE_SLOTS: readonly ImageSlotSpec[] = [
  { slot: "logo", label: "Main logo", help: "For light backgrounds: quotes, invoices, emails", shape: "wide", needed: true },
  { slot: "logoDark", label: "Logo for dark backgrounds", help: "A white or light version, for the Customer Hub header", shape: "wide-dark", needed: false },
  { slot: "icon", label: "Square icon", help: "At least 512 × 512. Used as the browser tab icon and app icon", shape: "square", needed: true },
  { slot: "emailHeader", label: "Email header", help: "1200 × 300, across the top of emails", shape: "banner", needed: false },
  { slot: "shareImage", label: "Social sharing image", help: "1200 × 630, shown when you share a quote or offer link", shape: "banner", needed: false },
  { slot: "badge", label: "Signature or badge", help: "Optional: an award, trust badge or signature", shape: "square", needed: false },
];

export function fileSummary(name: string, bytes: number): string {
  return `${name} · ${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const ACRONYMS: ReadonlySet<string> = new Set(["VAT", "ABTA", "ATOL", "IATA"]);

/** "VAT number" reads "VAT number" mid-sentence; "Main logo" reads "main logo". */
function inSentence(label: string): string {
  return label.split(" ").map((word) => (ACRONYMS.has(word) ? word : word.toLowerCase())).join(" ");
}

/** The line under "Profile N% complete". */
export function missingText(missing: readonly CompletenessItem[]): string {
  if (missing.length === 0) return "Everything is filled in";
  const named = missing.slice(0, 3).map((item) => inSentence(item.label)).join(", ");
  const rest = missing.length - 3;
  return `Still to add: ${named}${rest > 0 ? ` and ${rest} more` : ""}`;
}

/** True when a history change would take the user off the page they are on. */
export function leavesPage(currentHref: string, nextUrl: string | URL | null | undefined): boolean {
  if (nextUrl === null || nextUrl === undefined) return false;
  return new URL(nextUrl, currentHref).pathname !== new URL(currentHref).pathname;
}
