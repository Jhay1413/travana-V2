import { db } from "../server/config/database";
import { plans, type InsertPlan } from "../shared/schema";
import { eq } from "drizzle-orm";

/** Yearly price = 10x monthly (two months free), the same prefill the Super Admin form uses. */
const yearly = (monthlyCents: number) => monthlyCents * 10;

const SEED_PLANS: InsertPlan[] = [
  {
    code: "starter", name: "Starter", branchLimit: 1, seatLimit: 10, priceCents: 4900, priceCentsYearly: yearly(4900),
    sortOrder: 10, tagline: "For a single shop getting started.", allowances: { whatsappMonthly: 1000, smsMonthly: 500 },
  },
  {
    code: "growth", name: "Growth", branchLimit: 4, seatLimit: 50, priceCents: 9900, priceCentsYearly: yearly(9900),
    sortOrder: 20, tagline: "For growing agencies with several shops.", allowances: { whatsappMonthly: 5000, smsMonthly: 2000 },
  },
  {
    code: "enterprise", name: "Enterprise", branchLimit: null, seatLimit: null, priceCents: 49900, priceCentsYearly: yearly(49900),
    sortOrder: 30, tagline: "For large agencies that need headroom.", allowances: { whatsappMonthly: 20000, smsMonthly: 10000 },
  },
];

async function main() {
  console.log("Seeding plans...");

  for (const plan of SEED_PLANS) {
    const [existing] = await db.select().from(plans).where(eq(plans.code, plan.code)).limit(1);

    if (existing) {
      // Name, limits and monthly price are re-applied as before. The catalogue fields are Super Admin
      // territory once set, so they are only filled while still empty and never overwritten.
      const emptyAllowances = Object.keys(existing.allowances ?? {}).length === 0;
      await db
        .update(plans)
        .set({
          name: plan.name,
          branchLimit: plan.branchLimit,
          seatLimit: plan.seatLimit,
          priceCents: plan.priceCents,
          ...(existing.priceCentsYearly === null ? { priceCentsYearly: plan.priceCentsYearly } : {}),
          ...(existing.tagline === null ? { tagline: plan.tagline } : {}),
          ...(existing.sortOrder === 0 ? { sortOrder: plan.sortOrder } : {}),
          ...(emptyAllowances ? { allowances: plan.allowances } : {}),
        })
        .where(eq(plans.code, plan.code));
      console.log(`  updated plan "${plan.code}" (branchLimit=${plan.branchLimit ?? "unlimited"})`);
    } else {
      await db.insert(plans).values(plan);
      console.log(`  created plan "${plan.code}" (branchLimit=${plan.branchLimit ?? "unlimited"})`);
    }
  }

  console.log("\nDone.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
