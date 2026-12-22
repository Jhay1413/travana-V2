/**
 * Types for the per-org AI + SendSeven usage metering module.
 * See docs/ai-usage-limits-plan.md — Phase 1 (monitor-only, no enforcement).
 */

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
  aiLimitsEnabled: boolean | null;
  sendsevenLimitsEnabled: boolean | null;
  enforcementMode: string | null;
  warnThresholdPct: number | null;
}
