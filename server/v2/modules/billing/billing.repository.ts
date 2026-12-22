import { and, eq, gt, inArray, isNotNull, or, sql } from "drizzle-orm";
import { db, withDbTransaction } from "../../config/database";
import { LOCK_WAIT_SECONDS, mapLockTimeout } from "./billing-lock-timeout";
import { orgBillingAccount, organization, type OrgBillingAccount } from "@shared/schema";

/** Ended subscriptions stay on the nightly reconcile list this long. */
export const ENDED_RECONCILE_DAYS = 30;

export type BillingLockState = Pick<OrgBillingAccount, "billingMode" | "status" | "lockedAt" | "pauseResumesAt">;

/** Everything on the account row that a caller may change; ids and timestamps are managed here. */
export type BillingAccountPatch = Partial<Omit<OrgBillingAccount, "id" | "orgId" | "createdAt" | "updatedAt">>;

export interface OrganizationPlanPatch {
  plan: string;
  seatLimit: number | null;
  /** Left untouched when undefined. */
  monthlySmsCreditLimit?: number;
}

export interface OrganizationPlanState {
  plan: string | null;
  seatLimit: number | null;
}

export interface OrganizationProfile {
  name: string;
  settings: Record<string, unknown>;
  createdAt: Date | null;
}

export const billingRepository = {
  /**
   * Runs `fn` in ONE transaction holding a per-agency advisory lock, so two billing writers for the same agency (two
   * webhooks, a webhook and a self-service action) run one after the other and each reads fresh state. Every repository
   * call inside joins the transaction (see withDbTransaction). The lock is released at commit or rollback.
   */
  async withOrgLock<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
    return withDbTransaction(async () => {
      // Wait for another billing writer for a bounded time only: a stuck holder must not pile up waiting requests (each
      // holds a pooled connection). The limit applies to the wait for the lock, then is lifted for the work itself.
      await db.execute(sql.raw(`set local lock_timeout = '${LOCK_WAIT_SECONDS}s'`));
      try {
        await db.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing:${orgId}`}))`);
      } catch (err) {
        throw mapLockTimeout(err);
      }
      await db.execute(sql`set local lock_timeout = 0`);
      return fn();
    });
  },

  /** What the organisation row currently says (what was actually applied), not what the billing account remembers. */
  async findOrganizationPlan(orgId: string): Promise<OrganizationPlanState | null> {
    const [row] = await db.select({ plan: organization.plan, seatLimit: organization.seatLimit }).from(organization).where(eq(organization.id, orgId)).limit(1);
    return row ?? null;
  },

  /** Name, join date and the old free-form settings (which may hold billing contact details from before this module). */
  async findOrganizationProfile(orgId: string): Promise<OrganizationProfile | null> {
    const [row] = await db.select({ name: organization.name, settings: organization.settings, createdAt: organization.createdAt }).from(organization).where(eq(organization.id, orgId)).limit(1);
    return row ? { name: row.name, settings: (row.settings as Record<string, unknown> | null) ?? {}, createdAt: row.createdAt } : null;
  },

  async findByOrgId(orgId: string): Promise<OrgBillingAccount | null> {
    const [row] = await db.select().from(orgBillingAccount).where(eq(orgBillingAccount.orgId, orgId)).limit(1);
    return row ?? null;
  },

  /** The few columns the access gate and the app banner need (one indexed read; null when the agency has no account row). */
  async findLockState(orgId: string): Promise<BillingLockState | null> {
    const [row] = await db
      .select({
        billingMode: orgBillingAccount.billingMode,
        status: orgBillingAccount.status,
        lockedAt: orgBillingAccount.lockedAt,
        pauseResumesAt: orgBillingAccount.pauseResumesAt,
      })
      .from(orgBillingAccount)
      .where(eq(orgBillingAccount.orgId, orgId))
      .limit(1);
    return row ?? null;
  },

  /**
   * The nightly reconcile's worklist: Stripe-driven accounts with a subscription that is still going (or being set up),
   * plus ones that ended in the last 30 days (a late event may still arrive). Older ended ones need no nightly call.
   */
  async listStripeSubscribedOrgIds(now: Date = new Date()): Promise<string[]> {
    const endedSince = new Date(now.getTime() - ENDED_RECONCILE_DAYS * 24 * 60 * 60 * 1000);
    const rows = await db
      .select({ orgId: orgBillingAccount.orgId })
      .from(orgBillingAccount)
      .where(
        and(
          eq(orgBillingAccount.billingMode, "stripe"),
          isNotNull(orgBillingAccount.stripeSubscriptionId),
          or(
            inArray(orgBillingAccount.status, ["incomplete", "trialing", "active", "past_due", "paused", "unpaid"]),
            and(eq(orgBillingAccount.status, "canceled"), gt(orgBillingAccount.canceledAt, endedSince)),
          ),
        ),
      );
    return rows.map((r) => r.orgId);
  },

  async findByStripeCustomerId(customerId: string): Promise<OrgBillingAccount | null> {
    const [row] = await db.select().from(orgBillingAccount).where(eq(orgBillingAccount.stripeCustomerId, customerId)).limit(1);
    return row ?? null;
  },

  /** The agency's account row, created in manual mode on first use (safe under concurrent calls). */
  async getOrCreate(orgId: string): Promise<OrgBillingAccount> {
    await db.insert(orgBillingAccount).values({ orgId }).onConflictDoNothing({ target: orgBillingAccount.orgId });
    const row = await billingRepository.findByOrgId(orgId);
    if (!row) throw new Error(`org_billing_account missing for ${orgId} after insert`);
    return row;
  },

  async update(orgId: string, patch: BillingAccountPatch): Promise<OrgBillingAccount | null> {
    const [row] = await db
      .update(orgBillingAccount)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(orgBillingAccount.orgId, orgId))
      .returning();
    return row ?? null;
  },

  /** The plan, seat limit and (optionally) SMS allowance of an agency on a Stripe subscription. */
  async applyOrganizationPlan(orgId: string, patch: OrganizationPlanPatch): Promise<void> {
    await db
      .update(organization)
      .set({
        plan: patch.plan,
        seatLimit: patch.seatLimit,
        ...(patch.monthlySmsCreditLimit !== undefined ? { monthlySmsCreditLimit: patch.monthlySmsCreditLimit } : {}),
      })
      .where(eq(organization.id, orgId));
  },
};
