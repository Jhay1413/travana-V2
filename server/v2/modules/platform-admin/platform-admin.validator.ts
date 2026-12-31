import { z } from 'zod';
import { planCodeSchema, createPlanBodySchema, updatePlanBodySchema } from '@shared/billing/plan.contract';
import { platformBillingModeBodySchema, platformCreditBodySchema } from '@shared/billing/platform-admin-billing.contract';
import { updateBotConfigValidator, enableBotValidator, setModeValidator } from '../bot-config/bot-config.validator';
import { createKnowledgeValidator, updateKnowledgeValidator } from '../knowledge-base/knowledge-base.validator';

export const orgIdParamSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
});

export const suspendOrgSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body:   z.object({ reason: z.string().min(3).max(500) }),
});

export const activateOrgSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body:   z.object({}).optional(),
});

export const changePlanSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body:   z.object({
    // Format only: the service checks the code exists in the plans table.
    plan:      planCodeSchema,
    seatLimit: z.number().int().positive().optional(),
  }),
});

export const auditLogQuerySchema = z.object({
  query: z.object({
    actorId: z.string().optional(),
    orgId:   z.string().uuid().optional(),
    action:  z.string().max(64).optional(),
    limit:   z.coerce.number().int().min(1).max(200).default(50),
    offset:  z.coerce.number().int().min(0).default(0),
  }),
});

export const listUsersQuerySchema = z.object({
  query: z.object({
    orgId:  z.string().uuid().optional(),
    search: z.string().max(100).optional(),
    limit:  z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  }),
});

export const userIdParamSchema = z.object({
  params: z.object({ id: z.string() }),
});

export const orgUserParamsSchema = z.object({
  params: z.object({
    id:     z.string().uuid(),
    userId: z.string().min(1),
  }),
});

export const changeUserRoleSchema = z.object({
  params: z.object({
    id:     z.string().uuid(),
    userId: z.string().min(1),
  }),
  body: z.object({
    orgRole: z.enum(['org_admin', 'branch_manager', 'agent', 'homeworker', 'referral_agent']),
  }),
});

export const deactivateUserSchema = z.object({
  params: z.object({
    id:     z.string().uuid(),
    userId: z.string().min(1),
  }),
  body: z.object({ reason: z.string().max(500).optional() }).optional(),
});

export const updateCreditLimitSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    // null = follow the plan.
    limit:   z.number().int().min(0).max(2_147_483_647).nullable(),
    enabled: z.boolean().optional(),
  }),
});

export const updateOveragePriceSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.object({ priceCents: z.number().int().min(0) }),
});

export const topUpCreditsSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    credits: z.number().int().positive(),
    reason:  z.string().max(500).optional(),
  }),
});

export const usageHistoryQuerySchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  query: z.object({
    months: z.coerce.number().int().min(1).max(36).default(12),
  }),
});

export const listChargesQuerySchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  query: z.object({
    status: z.enum(['pending', 'invoiced', 'paid', 'written_off']).optional(),
    limit:  z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).default(0),
  }),
});

export const writeOffChargeSchema = z.object({
  params: z.object({
    id:       z.string().uuid(),
    chargeId: z.string().uuid(),
  }),
  body: z.object({ reason: z.string().max(500).optional() }).optional(),
});

const ASSIGNABLE_ROLE = z.enum([
  'org_admin',
  'branch_manager',
  'agent',
  'homeworker',
  'referral_agent',
]);

export const orgUserIdParamsSchema = z.object({
  params: z.object({
    id:     z.string().uuid(),
    userId: z.string().min(1),
  }),
});

export const addUserRoleBodySchema = z.object({
  params: z.object({
    id:     z.string().uuid(),
    userId: z.string().min(1),
  }),
  body: z.object({ role: ASSIGNABLE_ROLE }),
});

export const removeUserRoleParamsSchema = z.object({
  params: z.object({
    id:     z.string().uuid(),
    userId: z.string().min(1),
    role:   ASSIGNABLE_ROLE,
  }),
});

// AI + SendSeven usage limits & metering (platform-admin monitoring/config)

export const usageHistoryMonthsQuerySchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  query: z.object({
    months: z.coerce.number().int().min(1).max(24).default(6),
  }),
});

export const updateUsageLimitsSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    planTier:                 z.string().min(1).max(32).optional(),
    // `org_usage_limits.monthly_*_limit` columns are Postgres `integer` (int4)
    // — cap here so an oversized value fails with a clean 400 instead of a DB 500.
    monthlyAiTokenLimit:      z.number().int().min(0).max(2_147_483_647).nullable().optional(),
    monthlyAiMessageLimit:    z.number().int().min(0).max(2_147_483_647).nullable().optional(),
    monthlySendsevenMsgLimit: z.number().int().min(0).max(2_147_483_647).nullable().optional(),
    aiLimitsEnabled:          z.boolean().optional(),
    sendsevenLimitsEnabled:   z.boolean().optional(),
    enforcementMode:          z.enum(['monitor', 'enforce']).optional(),
    warnThresholdPct:         z.number().int().min(1).max(100).optional(),
  }),
});

/** Super Admin "Unlimited" switches: send only the ones being changed. */
export const updateUnlimitedSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z
    .object({
      isellChecks: z.boolean().optional(),
      whatsapp:    z.boolean().optional(),
      sms:         z.boolean().optional(),
    })
    .strict()
    .refine((b) => b.isellChecks !== undefined || b.whatsapp !== undefined || b.sms !== undefined, { message: 'Nothing to change' }),
});

export const usageOverviewQuerySchema = z.object({
  query: z.object({
    months: z.coerce.number().int().min(1).max(24).default(1),
  }),
});

export const modelPricingParamSchema = z.object({
  params: z.object({ model: z.string().min(1).max(64) }),
});

export const upsertModelPricingSchema = z.object({
  params: z.object({ model: z.string().min(1).max(64) }),
  body: z.object({
    inputMicrosPerMtok:       z.number().int().min(0),
    cachedInputMicrosPerMtok: z.number().int().min(0).default(0),
    outputMicrosPerMtok:      z.number().int().min(0).default(0),
  }),
});

// AI Assistant (bot persona + knowledge base) for one agency, edited by the Super Admin.
const orgParams = z.object({ id: z.string().uuid() });

export const orgBotConfigUpdateSchema = z.object({
  params: orgParams,
  body: updateBotConfigValidator.shape.body,
});

export const orgBotEnableSchema = z.object({
  params: orgParams,
  body: enableBotValidator.shape.body,
});

export const orgBotModeSchema = z.object({
  params: orgParams,
  body: setModeValidator.shape.body,
});

export const orgKnowledgeCreateSchema = z.object({
  params: orgParams,
  body: createKnowledgeValidator.shape.body,
});

export const orgKnowledgeEntryParamsSchema = z.object({
  params: z.object({ id: z.string().uuid(), entryId: z.string().uuid() }),
});

export const orgKnowledgeUpdateSchema = z.object({
  params: z.object({ id: z.string().uuid(), entryId: z.string().uuid() }),
  body: updateKnowledgeValidator.shape.body,
});

// Plan catalogue (Super Admin)
export const createPlanSchema = z.object({ body: createPlanBodySchema });
export const updatePlanSchema = z.object({ params: z.object({ code: planCodeSchema }), body: updatePlanBodySchema });
export const planCodeParamSchema = z.object({ params: z.object({ code: planCodeSchema }) });

// Org billing panel (Super Admin): mode switch, resync, account credit
export const orgBillingModeSchema = z.object({ params: z.object({ id: z.string().uuid() }), body: platformBillingModeBodySchema });
export const orgBillingCreditSchema = z.object({ params: z.object({ id: z.string().uuid() }), body: platformCreditBodySchema });

export const setSocialAccountsSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    accountIds: z.array(z.number().int().positive()).max(100),
  }).strict(),
});
