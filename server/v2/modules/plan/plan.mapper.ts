import type { Plan } from "@shared/schema";
import type { PlanCatalogueEntry, PublicPlan } from "@shared/billing/plan.contract";

const iso = (d: Date | string | null): string | null => (d === null ? null : new Date(d).toISOString());

/** A plan row in the shape the Super Admin catalogue returns (ISO dates, Stripe ids included). */
export function toCatalogueEntry(row: Plan): PlanCatalogueEntry {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    tagline: row.tagline,
    priceCents: row.priceCents,
    priceCentsYearly: row.priceCentsYearly,
    currency: row.currency,
    seatLimit: row.seatLimit,
    branchLimit: row.branchLimit,
    allowances: row.allowances ?? {},
    extraPrices: row.extraPrices ?? {},
    features: (row.features as Record<string, unknown> | null) ?? null,
    isPublic: row.isPublic,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    stripeProductId: row.stripeProductId,
    stripePriceMonthlyId: row.stripePriceMonthlyId,
    stripePriceYearlyId: row.stripePriceYearlyId,
    createdAt: iso(row.createdAt) as string,
    updatedAt: iso(row.updatedAt),
  };
}

/** What an agency may see: the same plan without the Stripe ids. */
export function toPublicPlan(row: Plan): PublicPlan {
  const { stripeProductId: _p, stripePriceMonthlyId: _m, stripePriceYearlyId: _y, ...rest } = toCatalogueEntry(row);
  return rest;
}
