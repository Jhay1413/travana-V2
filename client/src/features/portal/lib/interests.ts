/** Pure rules for the travel-interests screen. */

/** The set with the id added, or removed when it was already in it (the original is not changed). */
export function toggleId(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Saving needs at least one interest, and no save already in flight. */
export function canSaveInterests(count: number, saving: boolean): boolean {
  return count > 0 && !saving;
}

/**
 * Whether a customer is sent to the interests step: only one who has chosen none, and only when there is something to
 * choose. Either answer still unknown (loading or failed) sends nobody, so no one can be stranded there.
 */
export function shouldForceInterests(hasTags: boolean | undefined, tagCount: number | undefined): boolean {
  return hasTags === false && (tagCount ?? 0) > 0;
}

/**
 * Whether the links and prompts that lead to the interests screen are shown. Hidden only once the list has loaded and is
 * empty; while it is loading, or if it failed, they stay.
 */
export function shouldOfferInterests(tagCount: number | undefined): boolean {
  return tagCount !== 0;
}

/** Continue on the interests screen: with nothing to choose from it only moves on; otherwise the save rule applies. */
export function canContinueInterests(tagCount: number, selectedCount: number, saving: boolean): boolean {
  return tagCount === 0 ? !saving : canSaveInterests(selectedCount, saving);
}

/** The line above the save button. */
export function selectionText(count: number): string {
  return count === 0 ? "Select at least one interest to continue" : `${count} selected`;
}
