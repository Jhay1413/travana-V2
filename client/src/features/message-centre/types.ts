/** Client-side home of the Messages page contract; the server and client share one definition. */
export { LIMITS } from "@shared/messages/message-centre.contract";
export type {
  AutoMessageItem,
  AutoMessageKey,
  AutoMessageUpdate,
  AutoMessagesView,
  AutoState,
  AutoStateReason,
  AutoTiming,
  MessageCentreOverview,
  MessageDetailKey,
  MessageTemplateItem,
  QuickReply,
  QuickReplyInput,
  QuoteMessageInput,
  QuoteMessageSettings,
  RenderedReply,
  ReplyChannel,
  TemplateContent,
  TemplateDraftInput,
  TemplateStatus,
  TemplateUse,
  TestSendResult,
  UpcomingSends,
  WhatsappConnectionState,
  WhatsappNumber,
} from "@shared/messages/message-centre.contract";

export type MessageTabId = "templates" | "quote" | "updates" | "automatic";
