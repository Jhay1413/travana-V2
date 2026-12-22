import type { IsellOperatorAliasView } from "../types";

// Text for the "Remembered iSell operators" list on the Integrations page (pure, so it can be tested).

export const ALIASES_TITLE = "Remembered iSell operators";
export const ALIASES_INTRO = "When you fill a booking from iSell and pick a tour operator Travana could not match, Travana remembers the pick for next time. Remove one to be asked again.";
export const ALIASES_EMPTY = "Nothing remembered yet. The first time you pick an operator after filling a booking from iSell, it appears here.";

/** "Easyjet Holidays Limited → easyJet". */
export function aliasLine(alias: Pick<IsellOperatorAliasView, "supplierText" | "operatorName">): string {
  return `${alias.supplierText} → ${alias.operatorName}`;
}

/** The list as shown: by iSell name, A to Z. */
export function sortedAliases(list: readonly IsellOperatorAliasView[]): IsellOperatorAliasView[] {
  return [...list].sort((a, b) => a.supplierText.localeCompare(b.supplierText, "en", { sensitivity: "base" }));
}
