/**
 * Types for the per-org AI + SendSeven usage metering module.
 * See docs/ai-usage-limits-plan.md — Phase 1 (monitor-only, no enforcement).
 */

import type { UsageMetric, UsageTypeKey } from "@shared/usage/usage.contract";

export type AiUsageFeature =
  | "staff_chat"
  | "sendseven_bot"
  | "enquiry_ai"
  | "ai_ask"
  | "destination_guru"
  | "scraper_flights"
  | "scraper_itinerary"
  | "scraper_geo"
  | "scraper_fields"
  | "social_post"
  | "image_upscale"
  | "embedding"
  | "staff_chat_test"
  | "passport_read"
  | "isell_import";

export interface AiUsageTokens {
  promptTokens: number;
  completionTokens: number;
  cachedTokens?: number;
  totalTokens?: number;
}

export interface RecordAiUsageInput {
  orgId: string;
  feature: AiUsageFeature;
  site?: string;
  model: string;
  usage: AiUsageTokens;
  conversationId?: string;
  userId?: string | null;
}

/** "auto" = sent by the system with no agent (automatic customer messages); it is metered like a manual send. */
export type SendsevenSendSource = "manual" | "ai" | "auto";

export interface RecordSendsevenSendInput {
  orgId: string;
  source: SendsevenSendSource;
}

/** Optional detail a sender can give so the usage event is typed and attributed. */
export interface SendsevenSendDetail {
  type?: UsageTypeKey;
  userId?: string | null;
  branchId?: string | null;
  channelId?: string | null;
  channelType?: string | null;
  /** When set, the same (org, metric, key) is only counted once. */
  dedupeKey?: string | null;
  /** SendSeven answered that the send failed: the monthly counter is unchanged, no usage event is written. */
  failed?: boolean;
}

export interface RecordUsageInput {
  orgId: string | null | undefined;
  metric: UsageMetric;
  /** A UsageTypeKey, or free text for scrapes (supplier or host). */
  type: string;
  source: SendsevenSendSource;
  userId?: string | null;
  branchId?: string | null;
  channel?: string | null;
  /** Defaults to 1. */
  count?: number;
  /** When set, the same (org, metric, key) is only counted once. */
  dedupeKey?: string | null;
}

export interface UsageCheckResult {
  allowed: boolean;
  remaining: number | null;
  warnThresholdCrossed: boolean;
}

export interface AiUsagePeriodSummary {
  periodStart: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  messageCount: number;
  costMicros: number;
}

export interface SendsevenUsagePeriodSummary {
  periodStart: string;
  sentCount: number;
  aiSentCount: number;
}

export interface OrgUsageSummary {
  orgId: string;
  ai: AiUsagePeriodSummary;
  sendseven: SendsevenUsagePeriodSummary;
  /** The WhatsApp allowance that applies: the agency's override, else the plan's figure. */
  whatsappAllowance: {
    allowance: number | null;
    source: "agency" | "plan" | "unlimited" | null;
    override: number | null;
    planAllowance: number | null;
  };
  limits: {
    planTier: string;
    monthlyAiTokenLimit: number | null;
    monthlyAiMessageLimit: number | null;
    monthlySendsevenMsgLimit: number | null;
    aiLimitsEnabled: boolean;
    sendsevenLimitsEnabled: boolean;
    enforcementMode: string;
    warnThresholdPct: number;
  } | null;
  aiUsageCheck: UsageCheckResult;
  sendsevenUsageCheck: UsageCheckResult;
}

export interface OrgUsageHistory {
  orgId: string;
  ai: AiUsagePeriodSummary[];
  sendseven: SendsevenUsagePeriodSummary[];
}

/**
 * One row of the cross-org profit-analysis overview (platform-admin only).
 * Aggregates AI + SendSeven usage across a period window (see
 * `usageService.getUsageOverview`).
 */
export interface OrgUsageOverviewRow {
  orgId: string;
  orgName: string;
  totalTokens: number;
  aiMessageCount: number;
  costMicros: number;
  sentCount: number;
  aiSentCount: number;
  planTier: string | null;
  monthlyAiTokenLimit: number | null;
  monthlyAiMessageLimit: number | null;
  monthlySendsevenMsgLimit: number | null;
  whatsappUnlimited: boolean | null;
  aiLimitsEnabled: boolean | null;
  sendsevenLimitsEnabled: boolean | null;
  enforcementMode: string | null;
  warnThresholdPct: number | null;
  /** The effective WhatsApp allowance; monthlySendsevenMsgLimit is only the agency's override. */
  whatsappAllowance: number | null;
}

/** The overview row as read from the database, before the plan's allowance is applied. */
export type OrgUsageOverviewRecord = Omit<OrgUsageOverviewRow, "whatsappAllowance"> & { orgPlan: string | null };

/** Aggregates of usage_event, bucketed on the London calendar. */
export interface UsageMonthTotal {
  /** YYYY-MM */
  month: string;
  metric: UsageMetric;
  count: number;
}

export interface UsageDayTotal {
  /** YYYY-MM-DD */
  date: string;
  metric: UsageMetric;
  count: number;
}

export interface UsageTypeTotal {
  metric: UsageMetric;
  type: string;
  count: number;
}

export interface UsageAgentTotal {
  metric: UsageMetric;
  userId: string | null;
  userName: string | null;
  source: string;
  count: number;
}

export type UsageAlertKind = "warn80" | "over";

/** One alert email's claim row. `periodStart` is the London month's first day (YYYY-MM-DD). */
export interface UsageAlertClaim {
  orgId: string;
  metric: UsageMetric;
  periodStart: string;
  kind: UsageAlertKind;
}
