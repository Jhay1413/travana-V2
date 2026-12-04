import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { messagesApi, type ListMessagesQuery, type MessageCreate, type InternalNoteCreate } from "./messages.api";
import { invalidateConversationData } from "./conversation-invalidation";
import { messagesKeys } from "./messages-keys";
import { inboxConversationsApi } from "./inbox-conversations.api";
import { isPortalConversationId } from "../lib/portal-conversation-id";

export { messagesKeys };

export function useMessages(conversationId: string | null, enabled = true) {
  return useQuery({
    queryKey: messagesKeys.list(conversationId ?? ""),
    queryFn: () => messagesApi.list({ conversationId: conversationId as string }),
    // SendSeven threads only; a portal thread is read through useThreadMessages (use-thread-messages.ts).
    enabled: !!conversationId && enabled && !isPortalConversationId(conversationId),
    staleTime: 10_000,
  });
}

function useAfterWrite(conversationId?: string) {
  const qc = useQueryClient();
  return (targetConversationId?: string) => {
    const id = targetConversationId ?? conversationId;
    // A new message changes the conversation's last_message / preview / ordering: refresh its thread and detail, and
    // the list/counts of ITS source only (portal or SendSeven).
    if (id) invalidateConversationData(qc, [id]);
    else invalidateConversationData(qc);
  };
}

export function useSendMessage(conversationId?: string) {
  const afterWrite = useAfterWrite(conversationId);
  return useMutation({
    // Routed by conversation id: a portal reply goes to the portal endpoint, everything else to SendSeven.
    mutationFn: (body: MessageCreate) => inboxConversationsApi.sendMessage(body),
    onSuccess: () => afterWrite(),
  });
}

export function useCreateInternalNote(conversationId?: string) {
  const afterWrite = useAfterWrite(conversationId);
  return useMutation({
    mutationFn: (body: InternalNoteCreate) => messagesApi.createInternalNote(body),
    // The note may target a conversation other than the selected one (Mark done
    // on a non-selected row), so refresh the thread it was written to.
    onSuccess: (_data, variables) => afterWrite(variables.conversation_id),
  });
}

// Upload only — it does not send anything. The caller holds the returned ids and
// passes them as `attachments` on the eventual send, which is what lets a user
// attach several files and still post one message.
export function useUploadAttachment() {
  return useMutation({
    mutationFn: (file: File) => messagesApi.uploadAttachment(file),
  });
}

export function useMessageList(query: ListMessagesQuery, enabled = true) {
  return useQuery({
    queryKey: [...messagesKeys.list(query.conversationId), query.page ?? 1, query.cursor ?? null],
    queryFn: () => messagesApi.list(query),
    enabled: !!query.conversationId && enabled,
  });
}
