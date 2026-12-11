import type { AutoStateReason } from "@shared/messages/message-centre.contract";
import { registerAutoMessage } from "../auto-messages.registry";
import { hasOpeningHours } from "./opening-hours";
import { outOfHoursRepository } from "./out-of-hours.repository";
import { OUT_OF_HOURS_PURPOSE } from "./out-of-hours.types";

/**
 * Readiness for the Messages page: the reply needs opening hours to know when the shop is closed. Uses the agency's
 * default shop branch (the one an unlinked customer is judged by), or the only shop branch. Never throws.
 */
export async function checkOutOfHoursReady(orgId: string): Promise<AutoStateReason | null> {
  try {
    const shops = await outOfHoursRepository.listShopBranches(orgId);
    const relevant = shops.find((b) => b.isDefault) ?? (shops.length === 1 ? shops[0] : undefined);
    return relevant && hasOpeningHours(relevant.openingHours) ? null : "no_opening_hours";
  } catch (err) {
    console.error("[out-of-hours] could not read the branches for readiness:", err);
    return null;
  }
}

// Importing this file replaces the placeholder with the real definition (the hook file imports it, and the webhook and
// portal import the hook, so it is loaded whenever the server starts).
registerAutoMessage({
  key: OUT_OF_HOURS_PURPOSE,
  name: "Out-of-hours reply",
  delivery: "text",
  timing: () => ({ kind: "event", text: "When a client messages while the shop is closed" }),
  days: null,
  available: true,
  checkReady: ({ orgId }) => checkOutOfHoursReady(orgId),
});
