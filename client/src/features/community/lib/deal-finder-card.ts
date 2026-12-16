import type { DealFinderFeedItem } from "../types";

/** What the deal finder's card offers for a deal. Other people's deals are read-only. */
export interface DealFinderCardActions {
  canEdit: boolean;
  canRemove: boolean;
  /** Super Admin hid it: the owner still sees (and may change or remove) it, with a badge. */
  hiddenByTravana: boolean;
  /** The staff "Add to social posts" bar never shows on this board. */
  canAddToSocial: false;
}

export function dealFinderCardActions(item: Pick<DealFinderFeedItem, "mine" | "status">): DealFinderCardActions {
  return {
    canEdit: item.mine,
    canRemove: item.mine,
    hiddenByTravana: item.mine && item.status === "hidden",
    canAddToSocial: false,
  };
}

export const HIDDEN_BY_TRAVANA_LABEL = "Hidden by Travana";

/** What the Remove confirmation says. It names the effect on the agencies that already added the deal. */
export function removeConfirmCopy(title: string | null | undefined): { title: string; body: string } {
  const name = title?.trim() ? `"${title.trim()}"` : "this deal";
  return {
    title: "Remove this deal?",
    body: `${name} will leave the board. Agencies that already added it to their Social Posts keep their post, but will see it marked as withdrawn.`,
  };
}

/** The Edit / Remove toast after a save: only says "updated" and the agencies notice when the deal really changed. */
export function editedToast(contentChanged: boolean): { title: string; description: string } {
  return contentChanged
    ? { title: "Deal updated", description: "Agencies that added it will see that it changed." }
    : { title: "Deal saved", description: "Nothing on the card changed, so agencies were not notified." };
}

/** The toast after Remove. A deal Super Admin had hidden stays hidden, so it is not "withdrawn" for agencies. */
export function removedToast(status: "withdrawn" | "hidden"): { title: string; description: string } {
  return status === "hidden"
    ? { title: "Deal removed", description: "It was hidden by Travana, so it stays off every board and agencies are not told." }
    : { title: "Deal removed", description: "It has left the board. Agencies that added it will see it as withdrawn." };
}
