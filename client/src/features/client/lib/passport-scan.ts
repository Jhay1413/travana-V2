import type { PortalPassportReadResult } from "@shared/portal-passengers";
import { normalisePassportNumber, passportNumberError } from "@shared/passenger-rules";
import type { PassengerDraft } from "./client-passengers";

export const PASSPORT_SCANNED_MESSAGE = "Passport read from the photo. Check the details, then save.";

const blank = (v: string): boolean => v.trim() === "";

/** Passports are read in capitals; "SARAH-JANE" becomes "Sarah-Jane". */
function titleCase(value: string): string {
  return value.toLowerCase().replace(/(^|[\s'-])[a-z]/g, (c) => c.toUpperCase());
}

/** A UK number is exactly nine digits; anything else is a non-UK passport. */
export function isUkPassportNumber(value: string): boolean {
  return passportNumberError(value, false) === null;
}

/**
 * Puts what was read from a passport photo into the form, but ONLY into fields that are empty: nothing already typed
 * is overwritten. For the lead, name and date of birth belong to the client record, so only the passport fields are
 * filled. A number that is not nine digits also ticks "Non-UK passport". Pure; nothing is saved.
 */
export function applyPassportRead(draft: PassengerDraft, read: PortalPassportReadResult, opts: { isLead: boolean }): PassengerDraft {
  const next: PassengerDraft = { ...draft };
  const fill = (field: "firstName" | "surname" | "dateOfBirth" | "passportExpiry" | "passportIssueDate" | "nationality" | "sex", value: string | null) => {
    const v = value?.trim();
    if (v && blank(next[field])) next[field] = v;
  };

  if (!opts.isLead) {
    fill("firstName", read.givenNames ? titleCase(read.givenNames.trim()) : null);
    fill("surname", read.surname ? titleCase(read.surname.trim()) : null);
    fill("dateOfBirth", read.dateOfBirth);
  }
  if (read.passportNumber && blank(next.passportNumber)) {
    const compact = read.passportNumber.replace(/\s+/g, "");
    const nonUk = !isUkPassportNumber(compact);
    next.passportNonUk = nonUk;
    next.passportNumber = normalisePassportNumber(compact, nonUk);
  }
  fill("passportExpiry", read.expiryDate);
  fill("passportIssueDate", read.dateOfIssue);
  fill("nationality", read.nationality);
  fill("sex", read.sex);
  return next;
}
