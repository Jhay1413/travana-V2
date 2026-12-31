import { describe, expect, it } from "vitest";
import { updateCreditLimitSchema, updateUsageLimitsSchema } from "./platform-admin.validator";

const params = { id: "3f0e6f0a-6f0e-4a1e-9a0e-1f0e6f0a6f0e" };

describe("clearing an agency figure to follow the plan", () => {
  it("accepts null or a whole number for the text limit, and nothing else", () => {
    expect(updateCreditLimitSchema.safeParse({ params, body: { limit: null } }).success).toBe(true);
    expect(updateCreditLimitSchema.safeParse({ params, body: { limit: 0, enabled: false } }).success).toBe(true);
    for (const limit of [-1, 1.5, "100", 2_147_483_648, undefined]) {
      expect(updateCreditLimitSchema.safeParse({ params, body: { limit } }).success).toBe(false);
    }
  });

  it("accepts null for the WhatsApp figure", () => {
    expect(updateUsageLimitsSchema.safeParse({ params, body: { monthlySendsevenMsgLimit: null } }).success).toBe(true);
  });
});
