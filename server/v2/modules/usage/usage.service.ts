import { usageRepository } from "./usage.repository";
import { usageEventRepository } from "./usage-event.repository";
import { channelsService } from "../channels/channels.service";
import { planRepository } from "../plan/plan.repository";
import { effectiveWhatsappAllowance, usageAllowanceService } from "./usage-allowance.service";
import type { UsageMetric } from "@shared/usage/usage.contract";
import { startOfMonthUtc } from "../platform-admin/platform-admin-credits.repository";
import type { ModelPricing, InsertModelPricing, OrgUsageLimits, InsertOrgUsageLimits } from "@shared/schema";
import type {
  RecordAiUsageInput,
  RecordSendsevenSendInput,
  RecordUsageInput,
  SendsevenSendDetail,
  UsageCheckResult,
  OrgUsageSummary,
  OrgUsageHistory,
  AiUsagePeriodSummary,
  SendsevenUsagePeriodSummary,
  OrgUsageOverviewRow,
} from "./usage.types";

const MTOK = 1_000_000;
// The plan planService.getOrgPlan falls back to, and the warning level of an agency with no usage limits row.
const FALLBACK_PLAN_CODE = "starter";
const DEFAULT_WARN_THRESHOLD_PCT = 80;

/**
 * Pure cost calculation: (prompt - cached) * input rate + cached * cached
 * rate + completion * output rate, each rate per 1,000,000 tokens. Rounded
 * to the nearest integer micro, never negative. `cachedTokens` is clamped to
 * `promptTokens` so a bad/oversized cached count can never invert the sum.
 */
export function computeCostMicros(
  pricing: ModelPricing | null,
  usage: { promptTokens: number; completionTokens: number; cachedTokens: number },
): number {
  if (!pricing) return 0;

  const cachedTokens = Math.max(0, Math.min(usage.cachedTokens, usage.promptTokens));
  const uncachedPromptTokens = Math.max(0, usage.promptTokens - cachedTokens);

  const cost =
    (uncachedPromptTokens * pricing.inputMicrosPerMtok) / MTOK +
    (cachedTokens * pricing.cachedInputMicrosPerMtok) / MTOK +
    (usage.completionTokens * pricing.outputMicrosPerMtok) / MTOK;

  return Math.max(0, Math.round(cost));
}

function evaluateLimit(
  used: number,
  limit: number | null | undefined,
  warnThresholdPct: number,
  enforce: boolean,
): UsageCheckResult {
  if (limit === null || limit === undefined) {
    return { allowed: true, remaining: null, warnThresholdCrossed: false };
  }
  const remaining = limit - used;
  const warnThresholdCrossed = limit > 0 && used >= (limit * warnThresholdPct) / 100;
  const allowed = enforce ? used < limit : true;
  return { allowed, remaining, warnThresholdCrossed };
}

/**
 * Record one LLM call's usage against the org's ledger + monthly aggregate.
 * FAIL-OPEN: any error here is logged and swallowed so a metering DB blip
 * never breaks a tenant's AI feature. Mirrors `consumeSmsCredit`.
 */
export async function recordAiUsage(input: RecordAiUsageInput): Promise<void> {
  try {
    const promptTokens = input.usage.promptTokens ?? 0;
    const completionTokens = input.usage.completionTokens ?? 0;
    const cachedTokens = input.usage.cachedTokens ?? 0;
    const totalTokens = input.usage.totalTokens ?? promptTokens + completionTokens;

    const pricing = await usageRepository.getLatestPricing(input.model);
    const costMicros = computeCostMicros(pricing, { promptTokens, completionTokens, cachedTokens });

    await usageRepository.insertEvent({
      orgId: input.orgId,
      feature: input.feature,
      site: input.site,
      model: input.model,
      promptTokens,
      completionTokens,
      cachedTokens,
      totalTokens,
      costMicros,
      conversationId: input.conversationId,
      userId: input.userId ?? null,
    });

    await usageRepository.incrementAiMonthly(input.orgId, startOfMonthUtc(), {
      promptTokens,
      completionTokens,
      totalTokens,
      messageCount: input.feature === "embedding" || input.feature === "image_upscale" ? 0 : 1,
      costMicros,
    });
  } catch (err) {
    console.error("[usage] recordAiUsage failed (fail-open; AI call already completed):", err);
  }
}

/**
 * Record one usage event for the Monthly usage page. FAIL-OPEN: never throws, so metering can never break
 * the action that was counted. Does nothing without an org or with a count below 1.
 */
export async function recordUsage(input: RecordUsageInput): Promise<void> {
  const count = input.count ?? 1;
  if (!input.orgId || count < 1) return;
  try {
    await usageEventRepository.insert({
      orgId: input.orgId,
      branchId: input.branchId ?? null,
      userId: input.userId ?? null,
      metric: input.metric,
      type: input.type,
      channel: input.channel ?? null,
      source: input.source,
      count,
      dedupeKey: input.dedupeKey ?? null,
    });
  } catch (err) {
    // The driver's error can echo the row's values, so only its code is logged.
    console.error("[usage] recordUsage failed (fail-open):", input.metric, (err as { code?: string })?.code ?? "unknown error");
  }
}

/** Removes events that should no longer count (e.g. a social post deleted before it went out). FAIL-OPEN. */
export async function removeUsageByDedupeKeys(orgId: string, metric: UsageMetric, keys: string[]): Promise<void> {
  try {
    await usageEventRepository.deleteByDedupeKeys(orgId, metric, keys);
  } catch (err) {
    console.error("[usage] removeUsageByDedupeKeys failed (fail-open):", metric, (err as { code?: string })?.code ?? "unknown error");
  }
}

/** The send's channel type when it can be determined, else null. */
async function sendChannelType(orgId: string, detail: SendsevenSendDetail): Promise<string | null> {
  const given = detail.channelType?.trim().toLowerCase();
  if (given) return given;
  if (!detail.channelId) return null;
  try {
    return await channelsService.getChannelTypeCached(orgId, detail.channelId);
  } catch {
    return null;
  }
}

/**
 * Record one outbound SendSeven customer-facing message. FAIL-OPEN — never
 * block a send on a metering DB blip. Phase 1 has no cap enforcement here.
 *
 * The monthly counter counts every channel. The WhatsApp usage event is only written for a WhatsApp send, or
 * one whose channel type cannot be determined.
 */
export async function recordSendsevenSend(input: RecordSendsevenSendInput, detail: SendsevenSendDetail = {}): Promise<void> {
  try {
    await usageRepository.consumeSendsevenMessage(input.orgId, startOfMonthUtc(), {
      isAi: input.source === "ai",
    });
  } catch (err) {
    console.error("[usage] recordSendsevenSend failed (fail-open; send already completed):", err);
  }

  if (detail.failed) return;
  const channelType = await sendChannelType(input.orgId, detail);
  if (channelType !== null && channelType !== "whatsapp") return;
  await recordUsage({
    orgId: input.orgId,
    metric: "whatsapp",
    type: detail.type ?? "inbox_reply",
    source: input.source,
    userId: detail.userId,
    branchId: detail.branchId,
    channel: channelType,
    dedupeKey: detail.dedupeKey,
  });
}

/**
 * In `monitor` mode (or when limits/enablement are missing) this always
 * returns `allowed: true` — it still reports `remaining`/`warnThresholdCrossed`
 * when a limit is configured so the UI can show a warning banner.
 * Enforcement callers land in Phase 2.
 */
export async function checkAiAllowed(orgId: string): Promise<UsageCheckResult> {
  const limits = await usageRepository.getLimits(orgId);
  if (!limits || !limits.aiLimitsEnabled) {
    return { allowed: true, remaining: null, warnThresholdCrossed: false };
  }

  const monthly = await usageRepository.getAiMonthly(orgId, startOfMonthUtc());
  const used = monthly?.totalTokens ?? 0;
  const enforce = limits.enforcementMode === "enforce";

  return evaluateLimit(used, limits.monthlyAiTokenLimit, limits.warnThresholdPct, enforce);
}

export async function checkSendsevenAllowed(orgId: string): Promise<UsageCheckResult> {
  const limits = await usageRepository.getLimits(orgId);
  const unlimited = { allowed: true, remaining: null, warnThresholdCrossed: false };
  if (limits && !limits.sendsevenLimitsEnabled) return unlimited;

  const { allowance } = await usageAllowanceService.getWhatsappAllowance(orgId, limits?.monthlySendsevenMsgLimit ?? null, limits?.whatsappUnlimited ?? false);
  if (allowance === null) return unlimited;

  const monthly = await usageRepository.getSendsevenMonthly(orgId, startOfMonthUtc());
  const used = monthly?.sentCount ?? 0;
  const enforce = limits?.enforcementMode === "enforce";

  return evaluateLimit(used, allowance, limits?.warnThresholdPct ?? DEFAULT_WARN_THRESHOLD_PCT, enforce);
}

export async function getOrgUsageSummary(orgId: string): Promise<OrgUsageSummary> {
  const periodStart = startOfMonthUtc();

  const [limits, aiMonthly, sendsevenMonthly, aiUsageCheck, sendsevenUsageCheck] = await Promise.all([
    usageRepository.getLimits(orgId),
    usageRepository.getAiMonthly(orgId, periodStart),
    usageRepository.getSendsevenMonthly(orgId, periodStart),
    checkAiAllowed(orgId),
    checkSendsevenAllowed(orgId),
  ]);
  const whatsappAllowance = await usageAllowanceService.getWhatsappAllowance(orgId, limits?.monthlySendsevenMsgLimit ?? null, limits?.whatsappUnlimited ?? false);

  const ai: AiUsagePeriodSummary = {
    periodStart,
    promptTokens: aiMonthly?.promptTokens ?? 0,
    completionTokens: aiMonthly?.completionTokens ?? 0,
    totalTokens: aiMonthly?.totalTokens ?? 0,
    messageCount: aiMonthly?.messageCount ?? 0,
    costMicros: aiMonthly?.costMicros ?? 0,
  };

  const sendseven: SendsevenUsagePeriodSummary = {
    periodStart,
    sentCount: sendsevenMonthly?.sentCount ?? 0,
    aiSentCount: sendsevenMonthly?.aiSentCount ?? 0,
  };

  return {
    orgId,
    ai,
    sendseven,
    whatsappAllowance,
    limits: limits
      ? {
          planTier: limits.planTier,
          monthlyAiTokenLimit: limits.monthlyAiTokenLimit,
          monthlyAiMessageLimit: limits.monthlyAiMessageLimit,
          monthlySendsevenMsgLimit: limits.monthlySendsevenMsgLimit,
          aiLimitsEnabled: limits.aiLimitsEnabled,
          sendsevenLimitsEnabled: limits.sendsevenLimitsEnabled,
          enforcementMode: limits.enforcementMode,
          warnThresholdPct: limits.warnThresholdPct,
        }
      : null,
    aiUsageCheck,
    sendsevenUsageCheck,
  };
}

export async function getOrgUsageHistory(orgId: string, months = 6): Promise<OrgUsageHistory> {
  const { ai, sendseven } = await usageRepository.getOrgHistory(orgId, months);

  return {
    orgId,
    ai: ai.map((row) => ({
      periodStart: row.periodStart,
      promptTokens: row.promptTokens,
      completionTokens: row.completionTokens,
      totalTokens: row.totalTokens,
      messageCount: row.messageCount,
      costMicros: row.costMicros,
    })),
    sendseven: sendseven.map((row) => ({
      periodStart: row.periodStart,
      sentCount: row.sentCount,
      aiSentCount: row.aiSentCount,
    })),
  };
}

/** Raw limits row for a single org — platform-admin reads/edits this directly. */
export async function getLimits(orgId: string): Promise<OrgUsageLimits | null> {
  return usageRepository.getLimits(orgId);
}

/** Upsert an org's usage limits (platform-admin only). This module owns `org_usage_limits`. */
export async function upsertLimits(
  orgId: string,
  patch: Partial<InsertOrgUsageLimits>,
): Promise<OrgUsageLimits> {
  return usageRepository.upsertLimits(orgId, patch);
}

/**
 * Cross-org profit-analysis overview (platform-admin only), sorted by cost
 * descending. `periodFrom` is an inclusive `YYYY-MM-01` lower bound — pass
 * the current month's start for a single-period view, or further back to sum
 * multiple months per org.
 */
export async function getUsageOverview(periodFrom: string): Promise<OrgUsageOverviewRow[]> {
  const [rows, plans] = await Promise.all([usageRepository.getUsageOverview(periodFrom), planRepository.findAll()]);
  const byCode = new Map(plans.map((p) => [p.code, p]));
  return rows
    .map(({ orgPlan, ...row }) => {
      // Same fallback as planService.getOrgPlan, resolved here so the list costs one plans query.
      const plan = (orgPlan ? byCode.get(orgPlan) : undefined) ?? byCode.get(FALLBACK_PLAN_CODE);
      return { ...row, whatsappAllowance: effectiveWhatsappAllowance(row.monthlySendsevenMsgLimit, plan?.allowances ?? {}, row.whatsappUnlimited ?? false).allowance };
    })
    .sort((a, b) => b.costMicros - a.costMicros);
}

/** One row per model: the latest active pricing (platform-admin only). */
export async function listModelPricing(): Promise<ModelPricing[]> {
  return usageRepository.listLatestPricingPerModel();
}

/**
 * Create a new pricing version for a model, effective now — old rows are
 * never mutated so cost history stays accurate (platform-admin only).
 */
export async function createModelPricingVersion(input: InsertModelPricing): Promise<ModelPricing> {
  return usageRepository.insertPricing(input);
}

export const usageService = {
  computeCostMicros,
  recordAiUsage,
  recordSendsevenSend,
  recordUsage,
  removeUsageByDedupeKeys,
  checkAiAllowed,
  checkSendsevenAllowed,
  getOrgUsageSummary,
  getOrgUsageHistory,
  getLimits,
  upsertLimits,
  getUsageOverview,
  listModelPricing,
  createModelPricingVersion,
};
