// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, afterAll } from "vitest";
import { inArray } from "drizzle-orm";
import { db } from "../../config/database";
import { plans } from "@shared/schema";
import { planRepository as repo } from "./plan.repository";

const stamp = Date.now().toString(36);
const codes = {
  open: `it-open-${stamp}`,
  hidden: `it-hidden-${stamp}`,
  archived: `it-archived-${stamp}`,
};

afterAll(async () => {
  await db.delete(plans).where(inArray(plans.code, Object.values(codes)));
});

describe("plan catalogue", () => {
  it("applies the column defaults on create", async () => {
    const row = await repo.create({ code: codes.open, name: "Open", priceCents: 1000, sortOrder: 900 });
    expect(row).toMatchObject({ currency: "gbp", isPublic: true, isActive: true, allowances: {}, extraPrices: {}, priceCentsYearly: null, updatedAt: null });
  });

  it("findActivePublic hides private and archived plans; findAll shows everything, sorted", async () => {
    await repo.create({ code: codes.hidden, name: "Hidden", priceCents: 1000, sortOrder: 901, isPublic: false });
    await repo.create({ code: codes.archived, name: "Archived", priceCents: 1000, sortOrder: 902 });
    await repo.update(codes.archived, { isActive: false });

    const visible = (await repo.findActivePublic()).map((p) => p.code);
    expect(visible).toContain(codes.open);
    expect(visible).not.toContain(codes.hidden);
    expect(visible).not.toContain(codes.archived);

    const all = (await repo.findAll()).map((p) => p.code);
    expect(all).toEqual(expect.arrayContaining(Object.values(codes)));
    expect(all.indexOf(codes.open)).toBeLessThan(all.indexOf(codes.hidden));
    expect(all.indexOf(codes.hidden)).toBeLessThan(all.indexOf(codes.archived));
  });

  it("update patches the given fields, stamps updatedAt and never changes the code", async () => {
    const updated = await repo.update(codes.open, { priceCents: 2500, priceCentsYearly: 25000, allowances: { smsMonthly: 50 } });
    expect(updated).toMatchObject({ code: codes.open, priceCents: 2500, priceCentsYearly: 25000, allowances: { smsMonthly: 50 } });
    expect(updated!.updatedAt).toBeInstanceOf(Date);
    expect(await repo.update(`missing-${stamp}`, { name: "x" })).toBeNull();
  });

  it("findByStripePriceId maps a current price to its plan and interval, and an unknown price to null", async () => {
    await repo.update(codes.open, { stripePriceMonthlyId: `price_m_${stamp}`, stripePriceYearlyId: `price_y_${stamp}` });
    expect(await repo.findByStripePriceId(`price_m_${stamp}`)).toMatchObject({ plan: { code: codes.open }, interval: "month" });
    expect(await repo.findByStripePriceId(`price_y_${stamp}`)).toMatchObject({ plan: { code: codes.open }, interval: "year" });
    expect(await repo.findByStripePriceId(`price_old_${stamp}`)).toBeNull();
  });

  it("enforces unique codes", async () => {
    await expect(repo.create({ code: codes.open, name: "Dup", priceCents: 1 })).rejects.toThrow();
  });
});
