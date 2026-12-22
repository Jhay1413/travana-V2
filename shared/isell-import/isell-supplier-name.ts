// iSell shows a tour operator as its legal name ("Easyjet Holidays Limited"); the agency's own list may say "easyJet". These pure
// helpers (shared by the server and the client) turn that text into a stable key, so a staff pick can be remembered per agency.

const LEGAL_SUFFIX = /[\s,]+(?:limited|ltd|plc|llp|llc|inc|gmbh|s\.?a\.?|b\.?v\.?|pty|co)\.?$/i;

/** "Easyjet Holidays Limited" -> "Easyjet Holidays". */
export function stripLegalSuffix(name: string): string {
  let out = name.trim();
  for (let i = 0; i < 3; i += 1) {
    const next = out.replace(LEGAL_SUFFIX, "").trim();
    if (next === out) break;
    out = next;
  }
  return out.replace(/[,.\s]+$/, "");
}

/** The key a remembered operator is stored under: lower case, legal suffixes stripped, whitespace collapsed. "" when nothing is left. */
export function normaliseSupplierKey(text: string | null | undefined): string {
  return stripLegalSuffix((text ?? "").replace(/\s+/g, " ")).toLowerCase().replace(/\s+/g, " ").trim();
}
