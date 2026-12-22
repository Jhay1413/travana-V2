import type { IsellDispatchStatus, IsellRequestReason } from "@shared/schema";

/** What the owner sees of the Grok routine setup. The secret is never part of it: only whether one is stored. */
export interface GrokRoutineConfigView {
  /** The address is write-only like the secret: whether one is saved, and a masked preview (host and last 4 characters). */
  hasUrl: boolean;
  urlPreview: string | null;
  enabled: boolean;
  hasSecret: boolean;
  lastTriggeredAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  /** Requests Travana is waiting on Grok for, and the ones given up on ("no reply") in the last 30 days. */
  pendingRequests: number;
  noReplyRequests: number;
}

export interface GrokRoutineSaveInput {
  /** undefined keeps the stored address; null clears it. */
  webhookUrl?: string | null;
  /** Write-only. undefined keeps the stored secret. */
  secret?: string;
  enabled: boolean;
}

/** One booking Travana wants checked. No customer names. */
export interface GrokRef {
  hays_ref: string;
  reason: IsellRequestReason;
  target_date: string;
}

export interface GrokDispatchPayload {
  date: string;
  refs: GrokRef[];
}

/** The platform routine's trigger: how many requests wait, nothing else (the bot calls list_platform_jobs for the rest). */
export interface GrokPlatformPayload {
  date: string;
  pending: number;
}

export interface GrokTestPayload {
  test: true;
  date: string;
}

export interface OutboundWebhook {
  url: string;
  /** The exact bytes that were signed. */
  body: string;
  headers: Record<string, string>;
}

/** The only place a request leaves the server; tests inject a fake so nothing touches the network. */
export type WebhookSender = (request: OutboundWebhook) => Promise<{ status: number }>;

export interface DispatchOutcome {
  status: IsellDispatchStatus;
  error: string | null;
}

export interface TestOutcome {
  ok: boolean;
  status: IsellDispatchStatus;
  httpStatus: number | null;
  error: string | null;
}
