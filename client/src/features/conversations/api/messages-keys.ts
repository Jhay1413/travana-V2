// Query keys for message threads. Kept apart from use-messages.ts so the invalidation helpers can use them without an import cycle.
export const messagesKeys = {
  all: ["messages"] as const,
  list: (conversationId: string) => [...messagesKeys.all, "list", conversationId] as const,
  detail: (id: string) => [...messagesKeys.all, "detail", id] as const,
};
