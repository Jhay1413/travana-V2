import { describe, expect, it } from "vitest";
import { createPlanBodySchema, planFeaturesSchema, updatePlanBodySchema } from "../billing/plan.contract";
import { platformGrokPrompt, platformMcpUrl, platformSetupSteps } from "./platform-prompt";
import { ISELL_MODES, NOT_CONNECTED_MESSAGE, SEND_LOGIN_MESSAGE, pausedMessage, planAllowsIsell } from "./isell-settings.contract";

describe("planAllowsIsell: a missing switch counts as on", () => {
  it("is on for no features, empty features, other keys and true; off only for false", () => {
    for (const f of [null, undefined, {}, { other: false }, { isellCheck: true }]) expect(planAllowsIsell(f as Record<string, unknown> | null | undefined)).toBe(true);
    expect(planAllowsIsell({ isellCheck: false })).toBe(false);
  });
});

describe("plan features schema", () => {
  it("accepts the iSell switch on create and update and refuses unknown switches", () => {
    expect(planFeaturesSchema.safeParse({ isellCheck: false }).success).toBe(true);
    expect(planFeaturesSchema.safeParse({}).success).toBe(true);
    expect(planFeaturesSchema.safeParse({ isellCheck: "no" }).success).toBe(false);
    expect(planFeaturesSchema.safeParse({ sendPasswords: true }).success).toBe(false);
    expect(createPlanBodySchema.safeParse({ code: "team", name: "Team", priceCents: 100, features: { isellCheck: false } }).success).toBe(true);
    expect(updatePlanBodySchema.safeParse({ features: { isellCheck: true } }).success).toBe(true);
  });
});

describe("messages", () => {
  it("name the reason, never invent an address", () => {
    expect(pausedMessage("needs_mfa")).toBe("iSell paused: Travana needs a login code — contact support");
    expect(pausedMessage(null)).toBe("iSell paused — contact support");
    for (const text of [NOT_CONNECTED_MESSAGE, SEND_LOGIN_MESSAGE, pausedMessage("bad_login"), pausedMessage("captcha")]) expect(text).not.toMatch(/@|https?:\/\//);
  });
  it("there are exactly four modes (reader added)", () => {
    expect([...ISELL_MODES]).toEqual(["off", "byo_grok", "platform", "reader"]);
  });
});

describe("platform Grok prompt", () => {
  const prompt = platformGrokPrompt();

  it("uses the platform tools and the vault entry named exactly vault_label", () => {
    for (const needle of ["list_platform_jobs", "submit_platform_checks", "report_agency_problem", "agency.vault_label", "job_id"]) expect(prompt).toContain(needle);
  });

  it("checks the agency name before reading, and reports every problem kind", () => {
    expect(prompt).toContain("agency.name");
    for (const problem of ["wrong_agency", "needs_mfa", "bad_login", "captcha"]) expect(prompt).toContain(problem);
  });

  it("forbids passwords, writing to iSell and personal data in the summary and in free text", () => {
    expect(prompt).toMatch(/Never type, read out, print or repeat a password/);
    expect(prompt).toMatch(/Read only\. Never write/);
    expect(prompt).toContain("NEVER include names, dates of birth, email addresses or phone numbers");
    expect(prompt).toMatch(/only job ids and HAY references/);
  });

  it("holds no secret, token or address", () => {
    expect(prompt).not.toMatch(/trv_[0-9a-f]{8}_/);
    expect(prompt).not.toMatch(/https?:\/\//);
  });

  it("the connector steps point at the shared MCP endpoint and tell the admin never to type a password into Travana", () => {
    expect(platformMcpUrl("https://app.travana.test/")).toBe("https://app.travana.test/api/v2/isell/mcp");
    const steps = platformSetupSteps("https://app.travana.test").join("\n");
    expect(steps).toContain("https://app.travana.test/api/v2/isell/mcp");
    expect(steps).toMatch(/Never type a password into Travana/);
  });
});
