import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({ failure: undefined as unknown, updated: undefined as unknown, rows: [{ id: "r1" }] as unknown[] }));
vi.mock("../../config/database", () => ({
  db: {
    update: () => ({
      set: (v: unknown) => ({
        where: () => {
          state.updated = v;
          return { returning: async () => (state.failure ? Promise.reject(state.failure) : state.rows) };
        },
      }),
    }),
  },
}));

import { repointRuleTemplate } from "./auto-messages.repository";

beforeEach(() => {
  state.failure = undefined;
  state.updated = undefined;
  state.rows = [{ id: "r1" }];
});

describe("repointRuleTemplate", () => {
  it("changes only the template name and language of the rule", async () => {
    expect(await repointRuleTemplate("o1", "r1", { templateName: "hello_v2", templateLanguage: "en" }, "u1")).toBe(1);
    expect(state.updated).toMatchObject({ templateName: "hello_v2", templateLanguage: "en", updatedBy: "u1" });
    expect(Object.keys(state.updated as object).sort()).toEqual(["templateLanguage", "templateName", "updatedAt", "updatedBy"]);
  });
  it("is 0 when no rule of that agency matches", async () => {
    state.rows = [];
    expect(await repointRuleTemplate("o1", "nope", { templateName: "x", templateLanguage: "en" }, null)).toBe(0);
  });
  it("is 0 while the table does not exist yet, and lets other errors through", async () => {
    state.failure = Object.assign(new Error("relation does not exist"), { code: "42P01" });
    expect(await repointRuleTemplate("o1", "r1", { templateName: "x", templateLanguage: "en" }, null)).toBe(0);
    state.failure = Object.assign(new Error("lost"), { code: "08006" });
    await expect(repointRuleTemplate("o1", "r1", { templateName: "x", templateLanguage: "en" }, null)).rejects.toThrow("lost");
  });
});
