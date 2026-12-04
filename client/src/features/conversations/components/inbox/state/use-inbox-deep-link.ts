import { useCallback, useEffect, useRef, useState } from "react";
import { toUiConversation } from "../../../map";
import { useClientContactLink } from "../../../api/use-contact-link";
import type { SsConversation } from "../../../api/conversations.api";
import { useConversation, useConversations } from "../../../api/use-conversations-queries";
import { usePortalConversations } from "../../../api/use-portal-conversations";
import type { Conversation } from "../../../types";
import { deepLinkPending, parseInboxDeepLink, pickConversationToOpen, tabForConversation } from "../lib";
import type { InboxListTab } from "./derive-rows";

export interface InboxDeepLinkOptions {
  urlSearch: string;
  setTab: (tab: InboxListTab) => void;
  setSelectedId: (id: string | null) => void;
  /** Clears search, chips, filters and paging so the target is not hidden. */
  resetListView: () => void;
  openNewMessage: (clientId: string | null) => void;
  /** The tab currently shown; a late by-id resolve must not override a user's change. */
  tab: InboxListTab;
}

/**
 * Resolves `?conversation=<id>` and `?client=<clientId>` into a selection.
 *
 * A conversation target is always fetched by id, so it opens even when it sits
 * beyond the first loaded page; the inbox tab is switched to the one it lives
 * in. A client target goes clientId -> contact link -> that contact's
 * conversations -> the most recent open one (else the most recent of any
 * status); a linked client with none opens the new-message dialog pre-filled.
 * A client with no contact link opens the same dialog, so staff can still
 * start the conversation. While a target is pending, `holdSelection` blocks the
 * keeper and `pending` tells the owner to show a loading thread, so the latest
 * conversation never flashes first.
 */
export function useInboxDeepLink(opts: InboxDeepLinkOptions) {
  const { urlSearch, setTab, setSelectedId, resetListView, openNewMessage, tab } = opts;
  const [targetId, setTargetId] = useState<string | null>(null);
  const [clientTarget, setClientTarget] = useState<string | null>(null);
  // The deep-linked conversation as fetched by id; stands in for the selection
  // when the list page does not contain it.
  const [resolved, setResolved] = useState<Conversation | null>(null);
  const appliedConversation = useRef<string | null>(null);
  const appliedClient = useRef<string | null>(null);
  const keepScope = useRef<string | null>(null);
  const tabRef = useRef(tab);
  tabRef.current = tab;

  const startConversation = useCallback(
    (id: string) => {
      resetListView();
      setTab("open");
      setResolved(null);
      keepScope.current = null;
      setTargetId(id);
      setSelectedId(id);
    },
    [resetListView, setTab, setSelectedId],
  );

  useEffect(() => {
    const { conversationId, clientId } = parseInboxDeepLink(urlSearch);
    if (conversationId && conversationId !== appliedConversation.current) {
      appliedConversation.current = conversationId;
      startConversation(conversationId);
    }
    if (clientId && clientId !== appliedClient.current) {
      appliedClient.current = clientId;
      setClientTarget(clientId);
    }
  }, [urlSearch, startConversation]);

  const byId = useConversation(targetId);
  useEffect(() => {
    if (!targetId) return;
    if (byId.data && byId.data.id === targetId) {
      const ui = toUiConversation(byId.data);
      setResolved(ui);
      // startConversation put the inbox on "open"; any other tab now means the
      // user changed scope while the fetch was pending, so leave it alone.
      if (tabRef.current === "open") setTab(tabForConversation(ui, new Date()));
      setTargetId(null);
    } else if (byId.isError) {
      setTargetId(null);
    }
  }, [targetId, byId.data, byId.isError, setTab]);

  const link = useClientContactLink(clientTarget);
  const contactId = link.data?.contactId ?? null;
  const contactConversations = useConversations({ contactId: contactId ?? undefined, pageSize: 50 }, { enabled: !!contactId });
  // The client's own portal chat is a candidate too. It needs no SendSeven contact, so it is asked for by client id.
  const portalForClient = usePortalConversations(clientTarget ? { clientId: clientTarget, pageSize: 50 } : null);
  useEffect(() => {
    if (!clientTarget) return;
    // Wait for the portal answer (a failure counts as answered, with nothing to add).
    const portalSettled = portalForClient.isError || (portalForClient.isSuccess && !portalForClient.isPlaceholderData);
    if (!portalSettled) return;
    const portalItems = portalForClient.isSuccess ? portalForClient.data.items : [];

    // The SendSeven side: its conversations for the linked contact, or nothing when there is no link / no SendSeven.
    let sendSevenItems: SsConversation[] = [];
    let sendSevenFailed = false;
    if (link.isError) {
      sendSevenFailed = true;
    } else if (link.isSuccess && !contactId) {
      // No SendSeven contact for this client: only the portal chat (if any) can open.
    } else if (!contactId) {
      return;
    } else if (contactConversations.isError) {
      sendSevenFailed = true;
    } else {
      const data = contactConversations.data;
      if (!data || contactConversations.isPlaceholderData) return;
      sendSevenItems = data.items;
    }

    setClientTarget(null);
    // Same rule as before, now over both sources: the most recent OPEN conversation, else the most recent of any.
    const pick = pickConversationToOpen([...sendSevenItems, ...portalItems].map(toUiConversation), new Date());
    if (pick) startConversation(pick.id);
    else if (!sendSevenFailed) openNewMessage(clientTarget);
  }, [
    clientTarget,
    link.isError,
    link.isSuccess,
    contactId,
    contactConversations.data,
    contactConversations.isError,
    contactConversations.isPlaceholderData,
    portalForClient.isError,
    portalForClient.isSuccess,
    portalForClient.isPlaceholderData,
    portalForClient.data,
    openNewMessage,
    startConversation,
  ]);

  /**
   * True while the selection must not be replaced by the keeper: the target is
   * still being fetched, or it was fetched by id, is not on the current page,
   * and the list scope has not changed since.
   */
  const pending = deepLinkPending({
    urlSearch,
    appliedConversation: appliedConversation.current,
    appliedClient: appliedClient.current,
    targetId,
    clientTarget,
  });
  const isPending = pending.client || pending.conversationId !== null;
  const holdSelection = useCallback(
    (selectedId: string | null, scopeKey: string, inRows: boolean): boolean => {
      if (isPending) return true;
      if (!resolved || resolved.id !== selectedId || inRows) return false;
      if (keepScope.current === null) keepScope.current = scopeKey;
      return keepScope.current === scopeKey;
    },
    [isPending, resolved],
  );

  return { resolved, holdSelection, pending };
}
