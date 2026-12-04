import { useNeonClient } from "@/hooks/queries";
import type { NeonClient } from "@/features/client/types/neon-client";
import { useContactLink } from "../../../api/use-contact-link";
import type { Conversation } from "../../../types";
import { contactLinkMatch } from "../../client-link-section";

export interface ConversationClient {
  client: NeonClient | null;
  /** A portal chat whose client is still loading (it always has one, so "not linked" must not show meanwhile). */
  loading: boolean;
}

/**
 * The CRM client behind the open conversation. A portal chat already knows its client (`portalClientId`), so it is
 * read straight from the client record and never asks SendSeven's contact-link lookup; any other chat resolves it
 * through the contact link, as before. Both queries are cached by their own keys, so calling this from several
 * components costs one request each.
 */
export function useConversationClient(conversation: Conversation | null): ConversationClient {
  const portalClientId = conversation?.portalClientId ?? null;
  const link = useContactLink(
    portalClientId || !conversation ? null : conversation.contact.id,
    conversation && !portalClientId ? contactLinkMatch(conversation) : undefined,
  );
  const portalClient = useNeonClient(portalClientId ?? "");
  if (portalClientId) return { client: portalClient.data ?? null, loading: portalClient.isLoading };
  return { client: link.data?.linkedClient ?? null, loading: false };
}
