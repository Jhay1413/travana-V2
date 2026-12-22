import { db } from "../../config/database";
import { plans, organization, type Plan, type InsertPlan } from "@shared/schema";
import { and, asc, eq, or } from "drizzle-orm";

export type PlanPatch = Partial<Omit<InsertPlan, "code">>;

export const planRepository = {
  /** Every plan, archived ones included (Super Admin catalogue). */
  async findAll(): Promise<Plan[]> {
    return db.select().from(plans).orderBy(asc(plans.sortOrder), asc(plans.priceCents), asc(plans.code));
  },

  /** What agencies may choose from: active and public only. */
  async findActivePublic(): Promise<Plan[]> {
    return db
      .select()
      .from(plans)
      .where(and(eq(plans.isActive, true), eq(plans.isPublic, true)))
      .orderBy(asc(plans.sortOrder), asc(plans.priceCents), asc(plans.code));
  },

  async findByCode(code: string): Promise<Plan | null> {
    const [row] = await db.select().from(plans).where(eq(plans.code, code)).limit(1);
    return row ?? null;
  },

  /** The plan a Stripe Price belongs to, with the billing interval that Price is for. Archived Prices of a plan do not match. */
  async findByStripePriceId(priceId: string): Promise<{ plan: Plan; interval: "month" | "year" } | null> {
    const [row] = await db
      .select()
      .from(plans)
      .where(or(eq(plans.stripePriceMonthlyId, priceId), eq(plans.stripePriceYearlyId, priceId)))
      .limit(1);
    if (!row) return null;
    return { plan: row, interval: row.stripePriceMonthlyId === priceId ? "month" : "year" };
  },

  async findByOrg(orgId: string): Promise<Plan | null> {
    const [row] = await db
      .select({ plan: plans })
      .from(organization)
      .innerJoin(plans, eq(plans.code, organization.plan))
      .where(eq(organization.id, orgId))
      .limit(1);
    return row?.plan ?? null;
  },

  async create(values: InsertPlan): Promise<Plan> {
    const [row] = await db.insert(plans).values(values).returning();
    return row;
  },

  async update(code: string, patch: PlanPatch): Promise<Plan | null> {
    const [row] = await db
      .update(plans)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(plans.code, code))
      .returning();
    return row ?? null;
  },
};
