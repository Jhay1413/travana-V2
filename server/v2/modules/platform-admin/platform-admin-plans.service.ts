import { AppError } from '../../utils/error-handler';
import type { RequestActor } from '../../utils/request-actor';
import { isBillingConfigured } from '../../config/stripe';
import { getBillingGateway, type BillingGateway } from '../billing/stripe/billing-gateway';
import { planRepository, type PlanPatch } from '../plan/plan.repository';
import { toCatalogueEntry } from '../plan/plan.mapper';
import { platformAdminAuditRepository } from './platform-admin-audit.repository';
import type { CreatePlanInput, PlanCatalogueEntry, UpdatePlanInput } from '@shared/billing/plan.contract';
import type { Plan } from '@shared/schema';

async function recordAudit(actor: RequestActor, action: string, metadata: Record<string, unknown>): Promise<void> {
  try {
    await platformAdminAuditRepository.create({
      actorUserId: actor.userId,
      action,
      targetOrgId: null,
      targetUserId: null,
      metadata,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  } catch (err) {
    // The change already happened; do not undo it over an audit-write failure (same as the other admin actions).
    console.error('[platform-admin] audit write failed:', err);
  }
}

/** The audited, editable fields of a plan. */
function snapshot(p: Plan) {
  return {
    name: p.name,
    tagline: p.tagline,
    priceCents: p.priceCents,
    priceCentsYearly: p.priceCentsYearly,
    seatLimit: p.seatLimit,
    branchLimit: p.branchLimit,
    allowances: p.allowances,
    extraPrices: p.extraPrices,
    features: p.features,
    isPublic: p.isPublic,
    isActive: p.isActive,
    sortOrder: p.sortOrder,
  };
}

/** The stored keys with the sent ones applied: a number sets, null removes, a key not sent is kept. */
function mergeNumbers(stored: unknown, sent: Record<string, number | null | undefined>): Record<string, number> {
  const merged: Record<string, number> = { ...((stored as Record<string, number> | null) ?? {}) };
  for (const [key, value] of Object.entries(sent)) {
    if (value === null) delete merged[key];
    else if (value !== undefined) merged[key] = value;
  }
  return merged;
}

async function requirePlan(code: string): Promise<Plan> {
  const plan = await planRepository.findByCode(code);
  if (!plan) throw new AppError(`Plan "${code}" not found`, 404);
  return plan;
}

type PriceInterval = 'month' | 'year';

interface PriceOutcome {
  /** The price id to store on the plan (null = none). */
  priceId: string | null;
  action: 'unchanged' | 'created' | 'removed' | 'none';
  /** The superseded Price to archive once the new id is stored. */
  archive: string | null;
}

/**
 * Brings one interval's Stripe Price in line with the plan: reuses a live Price of the right amount, otherwise creates a new
 * one (existing subscribers keep the old Price, which is archived: grandfathering). An amount of null means "no such option".
 */
async function reconcilePrice(
  gateway: BillingGateway,
  plan: Plan,
  productId: string,
  interval: PriceInterval,
  amountCents: number | null,
  currentId: string | null,
): Promise<PriceOutcome> {
  if (amountCents === null) return { priceId: null, action: currentId ? 'removed' : 'none', archive: currentId };
  const current = currentId ? await gateway.getPrice(currentId) : null;
  if (current && current.active && current.amountCents === amountCents && current.interval === interval) {
    return { priceId: current.id, action: 'unchanged', archive: null };
  }
  const created = await gateway.createPrice(
    { productId, planCode: plan.code, amountCents, interval, currency: plan.currency },
    // Same inputs inside Stripe's 24h window return the same Price, so a retry after a failed save creates nothing new.
    { idempotencyKey: `plan-sync:${plan.id}:${interval}:${amountCents}:${productId}:${currentId ?? 'none'}` },
  );
  return { priceId: created.id, action: 'created', archive: current && current.active ? current.id : null };
}

export const platformAdminPlansService = {
  /** Whether Stripe is set up on this server (decides if the plans page offers "Sync to Stripe"). */
  stripeStatus(): { configured: boolean } {
    return { configured: isBillingConfigured() };
  },

  /**
   * Pushes the plan to Stripe: upserts the Product and makes sure a Price exists for the current monthly and yearly amounts.
   * An amount that changed gets a NEW Price and the old one is archived (subscribers on it keep paying their old amount).
   */
  async syncStripe(code: string, actor: RequestActor): Promise<PlanCatalogueEntry> {
    const before = await requirePlan(code);
    const gateway = await getBillingGateway(); // 503 BILLING_NOT_CONFIGURED without a Stripe key
    const product = await gateway.upsertProduct({ productId: before.stripeProductId, planCode: before.code, name: before.name, description: before.tagline });
    const monthly = await reconcilePrice(gateway, before, product.id, 'month', before.priceCents, before.stripePriceMonthlyId);
    const yearly = await reconcilePrice(gateway, before, product.id, 'year', before.priceCentsYearly, before.stripePriceYearlyId);

    const row = await planRepository.update(code, {
      stripeProductId: product.id,
      stripePriceMonthlyId: monthly.priceId,
      stripePriceYearlyId: yearly.priceId,
    });
    if (!row) throw new AppError(`Plan "${code}" not found`, 404);

    // Only after the new ids are saved: an archived Price can never be the one the plan points at.
    for (const old of [monthly.archive, yearly.archive]) {
      if (old) await gateway.archivePrice(old);
    }
    await recordAudit(actor, 'plan.stripe_sync', {
      code,
      productId: product.id,
      monthly: { action: monthly.action, from: before.stripePriceMonthlyId, to: monthly.priceId },
      yearly: { action: yearly.action, from: before.stripePriceYearlyId, to: yearly.priceId },
    });
    return toCatalogueEntry(row);
  },

  /** Every plan, archived included. */
  async list(): Promise<PlanCatalogueEntry[]> {
    return (await planRepository.findAll()).map(toCatalogueEntry);
  },

  async create(input: CreatePlanInput, actor: RequestActor): Promise<PlanCatalogueEntry> {
    if (await planRepository.findByCode(input.code)) {
      throw new AppError(`A plan with code "${input.code}" already exists`, 409);
    }
    const row = await planRepository.create({
      code: input.code,
      name: input.name,
      tagline: input.tagline ?? null,
      priceCents: input.priceCents,
      priceCentsYearly: input.priceCentsYearly ?? null,
      seatLimit: input.seatLimit ?? null,
      branchLimit: input.branchLimit ?? null,
      allowances: input.allowances ?? {},
      extraPrices: input.extraPrices ?? {},
      features: input.features ?? {},
      isPublic: input.isPublic ?? true,
      sortOrder: input.sortOrder ?? 0,
    });
    await recordAudit(actor, 'plan.create', { code: row.code, to: snapshot(row) });
    return toCatalogueEntry(row);
  },

  async update(code: string, input: UpdatePlanInput, actor: RequestActor): Promise<PlanCatalogueEntry> {
    const before = await requirePlan(code);
    const { allowances, extraPrices, ...fields } = input;
    const patch: PlanPatch = { ...fields };
    // Switches, allowances and prices per extra are merged into what the plan already carries (a key the form does not
    // know about is kept).
    if (input.features) patch.features = { ...((before.features as Record<string, unknown> | null) ?? {}), ...input.features };
    if (allowances) patch.allowances = mergeNumbers(before.allowances, allowances);
    if (extraPrices) patch.extraPrices = mergeNumbers(before.extraPrices, extraPrices);
    const row = await planRepository.update(code, patch);
    if (!row) throw new AppError(`Plan "${code}" not found`, 404);
    await recordAudit(actor, 'plan.update', { code, from: snapshot(before), to: snapshot(row) });
    return toCatalogueEntry(row);
  },

  /** Archive hides the plan from agencies and stops new assignments; organisations already on it keep it. */
  async archive(code: string, actor: RequestActor): Promise<PlanCatalogueEntry> {
    const before = await requirePlan(code);
    if (!before.isActive) return toCatalogueEntry(before);
    const row = await planRepository.update(code, { isActive: false });
    if (!row) throw new AppError(`Plan "${code}" not found`, 404);
    await recordAudit(actor, 'plan.archive', { code, from: { isActive: true }, to: { isActive: false } });
    return toCatalogueEntry(row);
  },
};
