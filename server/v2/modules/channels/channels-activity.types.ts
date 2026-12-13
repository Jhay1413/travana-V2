export interface ChannelEventWithActor {
  id: string;
  channelType: string;
  channelId: string | null;
  channelName: string | null;
  event: "reconnect_started" | "disconnected";
  actorName: string | null;
  createdAt: Date;
}

/** One London day of one automatic message purpose on one channel with one outcome. */
export interface AutoLogGroup {
  /** YYYY-MM-DD, London calendar day. */
  day: string;
  purpose: string;
  channel: string;
  status: "sent" | "skipped";
  count: number;
  latest: Date;
}

/** Who pressed the button; null ids when the request carried no agency or person (nothing is recorded then). */
export interface EventContext {
  orgId: string | null;
  userId: string | null;
}
