export const DEAL_FINDER_MIN_PASSWORD = 10;

export interface NewDealFinderDraft {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}

/** The first thing wrong with the "new deal finder" form, or null when it can be sent. The server checks again. */
export function validateNewDealFinder(draft: NewDealFinderDraft): string | null {
  if (!draft.firstName.trim()) return "Enter a first name.";
  if (!draft.lastName.trim()) return "Enter a last name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) return "Enter a valid email address.";
  return validateDealFinderPassword(draft.password);
}

export function validateDealFinderPassword(password: string): string | null {
  return password.length >= DEAL_FINDER_MIN_PASSWORD ? null : `The password must be at least ${DEAL_FINDER_MIN_PASSWORD} characters.`;
}

/** "16 Dec 2026", or "Never" when the account has not been used. */
export function formatLastActive(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "Never" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
