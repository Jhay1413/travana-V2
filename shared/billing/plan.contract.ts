import { z } from "zod";

/**
 * Plan catalogue contract shared by server and client.
 * Super Admin: /api/v2/platform-admin/plans. Agencies read the public list from /api/v2/plans.
 */

const MAX_INT = 2_147_483_647;

/** What a plan includes each month. A missing key means "not set" (shown as not included / unlimited by the page). */
export const planAllowancesSchema = z
  .object({
    whatsappMonthly: z.number().int().min(0).max(MAX_INT).optional(),
    smsMonthly: z.number().int().min(0).max(MAX_INT).optional(),
  })
  .strict();
export type PlanAllowances = z.infer<typeof planAllowancesSchema>;

/** Switches a plan can turn on or off. A missing key counts as on (every plan has the feature unless it says false). */
export const planFeaturesSchema = z
  .object({
    isellCheck: z.boolean().optional(),
  })
  .strict();
export type PlanFeatures = z.infer<typeof planFeaturesSchema>;

/** Immutable lowercase slug: starts with a letter, then letters, digits or hyphens. */
export const PLAN_CODE_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;
export const planCodeSchema = z
  .string()
  .regex(PLAN_CODE_PATTERN, "Code must be 2-32 lowercase letters, numbers or hyphens, starting with a letter");

const priceCents = z.number().int("Price must be a whole number of pence").min(0, "Price cannot be negative").max(MAX_INT);
const limit = z.number().int().min(1, "Limit must be at least 1").max(MAX_INT).nullable();

/** Monthly price is required on create; yearly is optional (null = no yearly option). */
export const createPlanBodySchema = z
  .object({
    code: planCodeSchema,
    name: z.string().trim().min(1, "Name is required").max(80),
    tagline: z.string().trim().max(160).nullable().optional(),
    priceCents,
    priceCentsYearly: priceCents.nullable().optional(),
    seatLimit: limit.optional(),
    branchLimit: limit.optional(),
    allowances: planAllowancesSchema.optional(),
    features: planFeaturesSchema.optional(),
    isPublic: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
  })
  .strict();
export type CreatePlanInput = z.infer<typeof createPlanBodySchema>;

/** The code is immutable, so it is not accepted here (`.strict()` rejects it). */
export const updatePlanBodySchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(80),
    tagline: z.string().trim().max(160).nullable(),
    priceCents,
    priceCentsYearly: priceCents.nullable(),
    seatLimit: limit,
    branchLimit: limit,
    allowances: planAllowancesSchema,
    features: planFeaturesSchema,
    isPublic: z.boolean(),
    sortOrder: z.number().int().min(0).max(10_000),
  })
  .partial()
  .strict()
  .refine((b) => Object.keys(b).length > 0, { message: "Provide at least one field to update" });
export type UpdatePlanInput = z.infer<typeof updatePlanBodySchema>;

/** A plan as the Super Admin sees it (JSON: dates are ISO strings). */
export interface PlanCatalogueEntry {
  id: string;
  code: string;
  name: string;
  tagline: string | null;
  priceCents: number;
  priceCentsYearly: number | null;
  currency: string;
  seatLimit: number | null;
  branchLimit: number | null;
  allowances: PlanAllowances;
  features: Record<string, unknown> | null;
  isPublic: boolean;
  isActive: boolean;
  sortOrder: number;
  stripeProductId: string | null;
  stripePriceMonthlyId: string | null;
  stripePriceYearlyId: string | null;
  createdAt: string;
  updatedAt: string | null;
}

/** A plan as an agency sees it: the same row without the Stripe ids. */
export type PublicPlan = Omit<PlanCatalogueEntry, "stripeProductId" | "stripePriceMonthlyId" | "stripePriceYearlyId">;

/** The yearly price a form prefills from the monthly price (editable). */
export function defaultYearlyCents(monthlyCents: number): number {
  return monthlyCents * 10;
}
