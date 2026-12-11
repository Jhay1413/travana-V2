import type { MessageDetailKey, QuickReply, QuickReplyInput, ReplyChannel } from "@shared/messages/message-centre.contract";

export type { QuickReply, QuickReplyInput, ReplyChannel };

/** Who is asking: ids come from the request scope, never from the body. */
export interface QuickReplyActor {
  orgId: string;
  userId: string;
}

/** Details a ready-made reply may carry (the only ones the Inbox can fill in). */
export const QUICK_REPLY_DETAILS: readonly MessageDetailKey[] = [
  "first_name",
  "destination",
  "departure_date",
  "agent_name",
  "shop_phone",
];

export const REPLY_CHANNELS: readonly ReplyChannel[] = ["whatsapp", "messenger", "instagram", "portal"];

export interface QuickReplyWrite {
  title: string;
  body: string;
  channels: ReplyChannel[];
  visibility: "team" | "me";
  ownerUserId: string | null;
}

export interface RenderTarget {
  conversationId?: string;
  clientId?: string;
}
