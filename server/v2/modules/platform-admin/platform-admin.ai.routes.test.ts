import { describe, it, expect, vi } from "vitest";
import type { Request } from "express";

const { stub, guards } = vi.hoisted(() => ({
  stub: () => new Proxy({}, { get: () => () => undefined }),
  guards: { isAuthenticated: () => undefined, requirePlatformAdmin: () => undefined },
}));

vi.mock("./platform-admin.controller", () => ({ platformAdminController: stub() }));
vi.mock("../../middlewares/auth", () => guards);

import router from "./platform-admin.routes";
import { validate } from "../../middlewares/validation.middleware";
import { orgBotConfigUpdateSchema, orgBotModeSchema, orgKnowledgeCreateSchema, orgKnowledgeUpdateSchema } from "./platform-admin.validator";

interface Layer {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
}
const stack = (router as unknown as { stack: Layer[] }).stack;

describe("platform-admin AI Assistant routes", () => {
  it.each([
    ["get", "/organizations/:id/bot-config"],
    ["put", "/organizations/:id/bot-config"],
    ["post", "/organizations/:id/bot-config/enable"],
    ["post", "/organizations/:id/bot-config/disable"],
    ["put", "/organizations/:id/bot-config/mode"],
    ["get", "/organizations/:id/knowledge-base"],
    ["post", "/organizations/:id/knowledge-base"],
    ["put", "/organizations/:id/knowledge-base/:entryId"],
    ["delete", "/organizations/:id/knowledge-base/:entryId"],
  ])("exposes %s %s behind requirePlatformAdmin", (method, path) => {
    const layer = stack.find((l) => l.route?.path === path && l.route.methods[method]);
    expect(layer).toBeDefined();
    expect(layer!.route!.stack[0]!.handle).toBe(guards.requirePlatformAdmin);
  });
});

describe("AI Assistant request schemas", () => {
  const ORG = "3f2b8c1e-6a4d-4b1e-9c7a-2d5e8f0a1b3c";
  const ENTRY = "7a1f4c2e-8b3d-4e5f-a6b7-c8d9e0f1a2b3";
  async function run(schema: Parameters<typeof validate>[0], body: unknown, params: Record<string, string>) {
    const next = vi.fn();
    await validate(schema)({ body, params, query: {} } as unknown as Request, {} as never, next);
    return next.mock.calls[0]?.[0] as { statusCode?: number } | undefined;
  }

  it("accepts a bot config edit with a greeting and rules", async () => {
    expect(await run(orgBotConfigUpdateSchema, { greeting: "Hi!", rules: [{ text: "Be kind", audience: "general" }] }, { id: ORG })).toBeUndefined();
  });

  it("rejects a non-uuid org id and a bad mode", async () => {
    expect((await run(orgBotConfigUpdateSchema, {}, { id: "nope" }))?.statusCode).toBe(400);
    expect((await run(orgBotModeSchema, { mode: "auto" }, { id: ORG }))?.statusCode).toBe(400);
    expect(await run(orgBotModeSchema, { mode: "draft" }, { id: ORG })).toBeUndefined();
  });

  it("validates knowledge entries and the entry id", async () => {
    expect(await run(orgKnowledgeCreateSchema, { title: "Fees", content: "None" }, { id: ORG })).toBeUndefined();
    expect((await run(orgKnowledgeCreateSchema, { title: "Fees" }, { id: ORG }))?.statusCode).toBe(400);
    expect(await run(orgKnowledgeUpdateSchema, { title: "Fees 2" }, { id: ORG, entryId: ENTRY })).toBeUndefined();
    expect((await run(orgKnowledgeUpdateSchema, { title: "x" }, { id: ORG, entryId: "bad" }))?.statusCode).toBe(400);
  });
});
