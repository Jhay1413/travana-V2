import { describe, it, expect, vi } from "vitest";
import type { Request } from "express";

const { stub, guards } = vi.hoisted(() => ({
  stub: () => new Proxy({}, { get: () => () => undefined }),
  guards: { isAuthenticated: () => undefined, requirePlatformAdmin: () => undefined },
}));

vi.mock("./platform-admin.controller", () => ({ platformAdminController: stub() }));
vi.mock("./platform-admin-plans.controller", () => ({ platformAdminPlansController: stub() }));
vi.mock("./platform-admin-billing.controller", () => ({ platformAdminBillingController: stub() }));
vi.mock("../../middlewares/auth", () => guards);

import router from "./platform-admin.routes";
import { validate } from "../../middlewares/validation.middleware";
import {
  changePlanSchema,
  createPlanSchema,
  orgBillingCreditSchema,
  orgBillingModeSchema,
  planCodeParamSchema,
  updatePlanSchema,
  updateUnlimitedSchema,
} from "./platform-admin.validator";

interface Layer {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
}
const stack = (router as unknown as { stack: Layer[] }).stack;

describe("platform-admin plan routes", () => {
  it.each([
    ["get", "/plans"],
    ["post", "/plans"],
    ["patch", "/plans/:code"],
    ["post", "/plans/:code/archive"],
    ["get", "/plans-stripe-status"],
    ["post", "/plans/:code/sync-stripe"],
  ])("exposes %s %s behind requirePlatformAdmin", (method, path) => {
    const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
    expect(layer).toBeDefined();
    expect(layer!.route!.stack[0]!.handle).toBe(guards.requirePlatformAdmin);
  });
});

async function run(schema: Parameters<typeof validate>[0], body: unknown, params: Record<string, string> = {}) {
  const next = vi.fn();
  await validate(schema)({ body, params, query: {} } as unknown as Request, {} as never, next);
  return next.mock.calls[0]?.[0] as { statusCode?: number; message?: string } | undefined;
}

describe("plan request schemas", () => {
  const valid = { code: "team-plus", name: "Team Plus", priceCents: 2000 };

  it("accepts a minimal create and a full create", async () => {
    expect(await run(createPlanSchema, valid)).toBeUndefined();
    expect(
      await run(createPlanSchema, {
        ...valid, tagline: "Hi", priceCentsYearly: 20000, seatLimit: 5, branchLimit: null,
        allowances: { whatsappMonthly: 100, smsMonthly: 0 }, isPublic: false, sortOrder: 3,
      }),
    ).toBeUndefined();
  });

  it.each(["Team", "t", "1team", "team plan", "team_plan", "a".repeat(33)])("rejects the code %j", async (code) => {
    expect((await run(createPlanSchema, { ...valid, code }))?.statusCode).toBe(400);
  });

  it("rejects negative, fractional and missing prices", async () => {
    expect((await run(createPlanSchema, { ...valid, priceCents: -1 }))?.statusCode).toBe(400);
    expect((await run(createPlanSchema, { ...valid, priceCents: 10.5 }))?.statusCode).toBe(400);
    expect((await run(createPlanSchema, { ...valid, priceCentsYearly: -5 }))?.statusCode).toBe(400);
    expect((await run(createPlanSchema, { code: "x1", name: "X" }))?.statusCode).toBe(400);
  });

  it("allows the yearly price to be omitted or null", async () => {
    expect(await run(createPlanSchema, { ...valid, priceCentsYearly: null })).toBeUndefined();
  });

  it("rejects unknown allowance keys, negative allowances and unknown body keys", async () => {
    expect((await run(createPlanSchema, { ...valid, allowances: { storage: 1 } }))?.statusCode).toBe(400);
    expect((await run(createPlanSchema, { ...valid, allowances: { smsMonthly: -1 } }))?.statusCode).toBe(400);
    expect((await run(createPlanSchema, { ...valid, stripeProductId: "prod_1" }))?.statusCode).toBe(400);
  });

  it("update: code is immutable, empty body rejected, partial accepted", async () => {
    expect(await run(updatePlanSchema, { priceCents: 100 }, { code: "starter" })).toBeUndefined();
    expect(await run(updatePlanSchema, { priceCentsYearly: null, tagline: null }, { code: "starter" })).toBeUndefined();
    expect((await run(updatePlanSchema, { code: "other" }, { code: "starter" }))?.statusCode).toBe(400);
    expect((await run(updatePlanSchema, {}, { code: "starter" }))?.statusCode).toBe(400);
    expect((await run(updatePlanSchema, { priceCents: -1 }, { code: "starter" }))?.statusCode).toBe(400);
    expect((await run(updatePlanSchema, { priceCents: 1 }, { code: "BAD CODE" }))?.statusCode).toBe(400);
  });

  it("archive validates the code param", async () => {
    expect(await run(planCodeParamSchema, undefined, { code: "starter" })).toBeUndefined();
    expect((await run(planCodeParamSchema, undefined, { code: "Nope!" }))?.statusCode).toBe(400);
  });
});

describe("platform-admin org billing routes", () => {
  it.each([
    ["get", "/organizations/:id/billing"],
    ["post", "/organizations/:id/billing/mode"],
    ["post", "/organizations/:id/billing/resync"],
    ["post", "/organizations/:id/billing/credit"],
  ])("exposes %s %s behind requirePlatformAdmin", (method, path) => {
    const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
    expect(layer).toBeDefined();
    expect(layer!.route!.stack[0]!.handle).toBe(guards.requirePlatformAdmin);
  });
});

describe("org billing request schemas", () => {
  const ORG = "3f2b8c1e-6a4d-4b1e-9c7a-2d5e8f0a1b3c";
  const REQ = "11111111-1111-4111-8111-111111111111";
  const credit = { amountPounds: 25, reason: "Goodwill", requestId: REQ };

  it("mode accepts only manual or stripe for a UUID agency", async () => {
    expect(await run(orgBillingModeSchema, { mode: "stripe" }, { id: ORG })).toBeUndefined();
    expect(await run(orgBillingModeSchema, { mode: "manual" }, { id: ORG })).toBeUndefined();
    expect((await run(orgBillingModeSchema, { mode: "free" }, { id: ORG }))?.statusCode).toBe(400);
    expect((await run(orgBillingModeSchema, {}, { id: ORG }))?.statusCode).toBe(400);
    expect((await run(orgBillingModeSchema, { mode: "stripe" }, { id: "not-a-uuid" }))?.statusCode).toBe(400);
  });

  it("credit accepts pounds and pence up to £1,000", async () => {
    expect(await run(orgBillingCreditSchema, credit, { id: ORG })).toBeUndefined();
    expect(await run(orgBillingCreditSchema, { ...credit, amountPounds: 0.01 }, { id: ORG })).toBeUndefined();
    expect(await run(orgBillingCreditSchema, { ...credit, amountPounds: 19.99 }, { id: ORG })).toBeUndefined();
    expect(await run(orgBillingCreditSchema, { ...credit, amountPounds: 1000 }, { id: ORG })).toBeUndefined();
  });

  it.each([0, -5, 1000.01, 1001, 5000, 1.005, Number.NaN])("credit rejects the amount %s", async (amountPounds) => {
    expect((await run(orgBillingCreditSchema, { ...credit, amountPounds }, { id: ORG }))?.statusCode).toBe(400);
  });

  it("credit needs a reason and a UUID request id, and rejects a string amount", async () => {
    expect((await run(orgBillingCreditSchema, { ...credit, reason: "" }, { id: ORG }))?.statusCode).toBe(400);
    expect((await run(orgBillingCreditSchema, { ...credit, reason: "ab" }, { id: ORG }))?.statusCode).toBe(400);
    expect((await run(orgBillingCreditSchema, { ...credit, reason: "x".repeat(201) }, { id: ORG }))?.statusCode).toBe(400);
    expect((await run(orgBillingCreditSchema, { ...credit, requestId: "abc" }, { id: ORG }))?.statusCode).toBe(400);
    expect((await run(orgBillingCreditSchema, { amountPounds: 5, reason: "Goodwill" }, { id: ORG }))?.statusCode).toBe(400);
    expect((await run(orgBillingCreditSchema, { ...credit, amountPounds: "25" }, { id: ORG }))?.statusCode).toBe(400);
  });
});

describe("changePlanSchema (no static enum)", () => {
  const ORG = "3f2b8c1e-6a4d-4b1e-9c7a-2d5e8f0a1b3c";
  it("accepts any well-formed code, rejects a malformed one", async () => {
    expect(await run(changePlanSchema, { plan: "custom-deal" }, { id: ORG })).toBeUndefined();
    expect((await run(changePlanSchema, { plan: "Custom Deal" }, { id: ORG }))?.statusCode).toBe(400);
  });
});

describe("unlimited routes (Super Admin only)", () => {
  it.each(["get", "patch"])("%s /organizations/:id/unlimited sits behind requirePlatformAdmin and validation", (method) => {
    const layer = stack.find((l) => l.route?.path === "/organizations/:id/unlimited" && l.route.methods[method]);
    expect(layer!.route!.stack[0]!.handle).toBe(guards.requirePlatformAdmin);
    expect(layer!.route!.stack).toHaveLength(3);
  });

  it("accepts booleans for the three switches only, at least one of them", async () => {
    const id = { id: "11111111-1111-4111-8111-111111111111" };
    expect(await run(updateUnlimitedSchema, { isellChecks: true }, id)).toBeUndefined();
    expect(await run(updateUnlimitedSchema, { whatsapp: false, sms: true }, id)).toBeUndefined();
    for (const body of [{}, { sms: "true" }, { social: true }]) expect((await run(updateUnlimitedSchema, body, id))?.statusCode).toBe(400);
    expect((await run(updateUnlimitedSchema, { sms: true }, { id: "nope" }))?.statusCode).toBe(400);
  });

  it("plans accept the iSell daily figure and reject a negative one", async () => {
    const valid = { code: "team-plus", name: "Team Plus", priceCents: 2000 };
    expect(await run(createPlanSchema, { ...valid, allowances: { isellDaily: 800 } })).toBeUndefined();
    expect(await run(updatePlanSchema, { allowances: { isellDaily: null } }, { code: "starter" })).toBeUndefined();
    expect((await run(createPlanSchema, { ...valid, allowances: { isellDaily: -1 } }))?.statusCode).toBe(400);
  });
});
