import type { AutoMessageItem, AutoMessagesView } from "@/features/message-centre";
import { TEST_SEND_KEYS } from "@/features/message-centre";

/**
 * The automatic messages a test can be sent for right now: the ones the server can test, that are switched on or can be,
 * with an approved template chosen. Only when the agency's automatic channel is WhatsApp.
 */
export function testCandidates(view: AutoMessagesView | undefined): AutoMessageItem[] {
  if (!view || view.channel !== "whatsapp") return [];
  return view.items.filter((i) => TEST_SEND_KEYS.includes(i.key) && (i.on || i.canSwitchOn) && i.template?.status === "approved");
}

export const NO_TEST_TEXT = "Pick an approved template on the Messages page to send a test.";
