/**
 * The one rule for what an agency's monthly allowance is. The Monthly usage page, Billing, the alert emails, the text
 * credit ledger and the Super Admin screens all read it from here.
 * The agency's WhatsApp and text figures are overrides only: null = follow the plan.
 */
import type { PlanAllowances } from "@shared/billing/plan.contract";
import { ISELL_LIMITS } from "@shared/isell-check/isell-check.contract";
import { DEFAULT_MONTHLY_SMS_CREDIT_LIMIT } from "@shared/schema";
import type { UsageMetric } from "@shared/usage/usage.contract";
import { planService } from "../plan/plan.service";
import { platformAdminCreditsRepository } from "../platform-admin/platform-admin-credits.repository";
import { usageRepository } from "./usage.repository";

const ALLOWANCE_KEYS: Record<UsageMetric, keyof PlanAllowances> = {
  whatsapp: "whatsappMonthly",
  sms: "smsMonthly",
  social: "socialMonthly",
  scrape: "scrapeMonthly",
};

/** The agency's own allowance figures for one month. null = no override, follow the plan. */
export interface AgencyAllowanceFigures {
  whatsappLimit: number | null;
  smsLimit: number | null;
  smsGranted: number;
  /** Super Admin "Unlimited": there is no allowance at all, whatever the override, the plan or granted credits say. */
  whatsappUnlimited?: boolean;
  smsUnlimited?: boolean;
}

export interface ResolvedAllowance {
  allowance: number | null;
  source: "agency" | "plan" | "unlimited" | null;
}

/** The three Super Admin "Unlimited" switches of one agency. */
export interface UnlimitedFlags {
  isellChecks: boolean;
  whatsapp: boolean;
  sms: boolean;
}

/** An agency's allowance with what it is made of, for the Super Admin screens. Granted text credits are not included. */
export interface EffectiveAllowance extends ResolvedAllowance {
  /** The agency's own figure; null = follows the plan. */
  override: number | null;
  /** The plan's figure; null when the plan sets none. */
  planAllowance: number | null;
}

/** `allowance` is null only for an unlimited agency (source "unlimited"). */
export type EffectiveTextAllowance = EffectiveAllowance;

/**
 * Unlimited (WhatsApp or texts): no allowance figure.
 * WhatsApp: the agency's override, else the plan's figure, else none.
 * Texts: the override, else the plan's figure, else the default; that month's granted credits are added on top.
 * Social posts and scrapes: the plan only.
 */
export function resolveAllowance(metric: UsageMetric, agency: AgencyAllowanceFigures, plan: PlanAllowances): ResolvedAllowance {
  const granted = metric === "sms" ? agency.smsGranted : 0;
  const unlimited = (metric === "whatsapp" && agency.whatsappUnlimited) || (metric === "sms" && agency.smsUnlimited);
  if (unlimited) return { allowance: null, source: "unlimited" };
  const override = metric === "whatsapp" ? agency.whatsappLimit : metric === "sms" ? agency.smsLimit : null;
  if (override !== null) return { allowance: override + granted, source: "agency" };
  const fromPlan = plan[ALLOWANCE_KEYS[metric]];
  if (fromPlan !== undefined) return { allowance: fromPlan + granted, source: "plan" };
  if (metric === "sms") return { allowance: DEFAULT_MONTHLY_SMS_CREDIT_LIMIT + granted, source: "plan" };
  return { allowance: null, source: null };
}

export function effectiveWhatsappAllowance(override: number | null, plan: PlanAllowances, unlimited = false): EffectiveAllowance {
  const resolved = resolveAllowance("whatsapp", { whatsappLimit: override, smsLimit: null, smsGranted: 0, whatsappUnlimited: unlimited }, plan);
  return { ...resolved, override, planAllowance: plan.whatsappMonthly ?? null };
}

export function effectiveTextAllowance(override: number | null, plan: PlanAllowances, unlimited = false): EffectiveTextAllowance {
  const resolved = resolveAllowance("sms", { whatsappLimit: null, smsLimit: override, smsGranted: 0, smsUnlimited: unlimited }, plan);
  return {
    allowance: resolved.allowance,
    source: resolved.source,
    override,
    planAllowance: plan.smsMonthly ?? null,
  };
}

/** iSell checks per London day: none for an unlimited agency, else the plan's figure, else the default. */
export function resolveIsellDailyLimit(unlimited: boolean, plan: PlanAllowances): number | null {
  if (unlimited) return null;
  return plan.isellDaily ?? ISELL_LIMITS.defaultChecksPerDay;
}

export const usageAllowanceService = {
  /** The agency's iSell checks per London day; null = unlimited. */
  async getIsellDailyLimit(orgId: string): Promise<number | null> {
    const [plan, unlimited] = await Promise.all([planService.getOrgPlan(orgId), this.getUnlimited(orgId)]);
    return resolveIsellDailyLimit(unlimited.isellChecks, plan.allowances ?? {});
  },

  /** Everything is limited unless the Super Admin switched it off for this agency. */
  async getUnlimited(orgId: string): Promise<UnlimitedFlags> {
    const limits = await usageRepository.getLimits(orgId);
    return {
      isellChecks: limits?.isellChecksUnlimited ?? false,
      whatsapp: limits?.whatsappUnlimited ?? false,
      sms: limits?.smsUnlimited ?? false,
    };
  },

  /** The agency's monthly text allowance before granted credits. */
  async getTextAllowance(orgId: string): Promise<EffectiveTextAllowance> {
    const [plan, config, unlimited] = await Promise.all([
      planService.getOrgPlan(orgId),
      platformAdminCreditsRepository.findOrgCreditConfig(orgId),
      this.getUnlimited(orgId),
    ]);
    return effectiveTextAllowance(config?.monthlySmsCreditLimit ?? null, plan.allowances ?? {}, unlimited.sms);
  },

  /** `override` and `unlimited` are the agency's org_usage_limits figures, which the caller has already read. */
  async getWhatsappAllowance(orgId: string, override: number | null, unlimited = false): Promise<EffectiveAllowance> {
    const plan = await planService.getOrgPlan(orgId);
    return effectiveWhatsappAllowance(override, plan.allowances ?? {}, unlimited);
  },
};
