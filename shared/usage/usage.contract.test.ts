import { describe, it, expect } from "vitest";
import {
  USAGE_METRICS,
  USAGE_METRIC_LABELS,
  alertSettingsBodySchema,
  usageMonthQuerySchema,
  usageSourceSchema,
  usageTypeLabel,
} from "./usage.contract";

describe("usage contract", () => {
  it("has a label for every metric", () => {
    expect(USAGE_METRICS).toEqual(["whatsapp", "sms", "social", "scrape"]);
    for (const metric of USAGE_METRICS) expect(USAGE_METRIC_LABELS[metric]).toBeTruthy();
  });

  it("labels known types and falls back to the key for free-text ones", () => {
    expect(usageTypeLabel("inbox_reply")).toBe("Two-way chats with clients");
    expect(usageTypeLabel("jet2.com")).toBe("jet2.com");
    expect(usageTypeLabel("toString")).toBe("toString");
  });

  it("accepts the three sources only", () => {
    for (const s of ["manual", "auto", "ai"]) expect(usageSourceSchema.safeParse(s).success).toBe(true);
    expect(usageSourceSchema.safeParse("system").success).toBe(false);
  });

  it("validates the month query", () => {
    expect(usageMonthQuerySchema.safeParse({ month: "2026-12" }).success).toBe(true);
    expect(usageMonthQuerySchema.safeParse({}).success).toBe(true);
    for (const month of ["2026-13", "2026-00", "2026-1", "2026-12-01", ""]) {
      expect(usageMonthQuerySchema.safeParse({ month }).success).toBe(false);
    }
  });

  it("requires both alert switches and nothing else", () => {
    expect(alertSettingsBodySchema.safeParse({ emailAt80: true, emailWhenOver: false }).success).toBe(true);
    expect(alertSettingsBodySchema.safeParse({ emailAt80: true }).success).toBe(false);
    expect(alertSettingsBodySchema.safeParse({ emailAt80: "yes", emailWhenOver: false }).success).toBe(false);
    expect(alertSettingsBodySchema.safeParse({ emailAt80: true, emailWhenOver: true, stop: true }).success).toBe(false);
  });
});
