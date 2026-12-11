/** Purposes that are never held: the customer asked for the sign-in link, and the out-of-hours reply answers a message just received. */
export const QUIET_HOURS_EXEMPT_PURPOSES: ReadonlySet<string> = new Set(["portal_sign_in", "out_of_hours"]);

/** What a held message needs to be dispatched again: the dispatch input, minus anything that must be fresh at release. */
export interface HeldDispatchPayload {
  orgId: string;
  clientId: string;
  purpose: string;
  triggerSource: string;
  channel?: "whatsapp" | "sms";
  actorId?: string | null;
  context: { bookingId?: string; triggerDaysBefore?: number };
}

/** The result of asking "should this automatic send be held?". */
export type HoldOutcome =
  /** Not held: send as normal. */
  | { kind: "pass" }
  /** Written to deferred_customer_messages: do not send now. */
  | { kind: "held"; releaseAt: Date; alreadyHeld: boolean }
  /** Quiet hours are on but the message could not be held: send nothing. */
  | { kind: "failed" };

export interface DueHeldRow {
  id: string;
  orgId: string;
  clientId: string | null;
  purpose: string;
  payload: Record<string, unknown>;
  releaseAt: Date;
}

export interface ReleaseSummary {
  /** False when another server instance held the lock, so this run did nothing. */
  lockAcquired: boolean;
  released: number;
  cancelled: number;
  /** Rows whose dispatch threw (never expected); they stay "released" and are not retried. */
  failed: number;
}
