import { describe, expect, it } from "vitest";
import { createPlatformTokenValidator } from "../isell-platform/isell-platform.validator";
import { isellModeValidator, isellPauseValidator, isellUpdateValidator } from "./isell-settings.validator";

const ORG = "3f2b8a2e-7c1d-4f5e-9a3b-0d1e2f3a4b5c";

describe("no iSell password is accepted anywhere: unknown fields are refused, not ignored", () => {
  it.each(["password", "isell_password", "secret", "passwd", "credentials", "username", "token"])("a %s in the mode body is a 400", (field) => {
    expect(isellModeValidator.safeParse({ params: { id: ORG }, body: { mode: "platform", [field]: "hunter2" } }).success).toBe(false);
  });

  it.each(["password", "isell_password", "secret", "username"])("a %s next to the vault label is a 400", (field) => {
    expect(isellUpdateValidator.safeParse({ params: { id: ORG }, body: { vaultLabel: "iSell - Acme", [field]: "hunter2" } }).success).toBe(false);
  });

  it("a password in the pause body, or in the token name body, is a 400", () => {
    expect(isellPauseValidator.safeParse({ params: { id: ORG }, body: { reason: "captcha", password: "x" } }).success).toBe(false);
    expect(createPlatformTokenValidator.safeParse({ body: { name: "Grok", password: "x" } }).success).toBe(false);
  });
});

describe("isellModeValidator", () => {
  it("accepts off, byo_grok and platform only", () => {
    for (const mode of ["off", "byo_grok", "platform"]) expect(isellModeValidator.safeParse({ params: { id: ORG }, body: { mode } }).success).toBe(true);
    for (const mode of ["PLATFORM", "own", "", null, 1]) expect(isellModeValidator.safeParse({ params: { id: ORG }, body: { mode } }).success).toBe(false);
  });

  it("needs an agency id that is a UUID", () => {
    expect(isellModeValidator.safeParse({ params: { id: "nope" }, body: { mode: "off" } }).success).toBe(false);
  });
});

describe("isellUpdateValidator", () => {
  it("accepts a label, a cap, or both; blank or null clears the label", () => {
    expect(isellUpdateValidator.safeParse({ params: { id: ORG }, body: { vaultLabel: "iSell - Acme" } }).success).toBe(true);
    expect(isellUpdateValidator.safeParse({ params: { id: ORG }, body: { dailyCap: 120 } }).success).toBe(true);
    expect(isellUpdateValidator.safeParse({ params: { id: ORG }, body: { vaultLabel: null, dailyCap: 1 } }).success).toBe(true);
  });

  it("refuses an empty body, a label over 80 characters and a cap outside 1 to 1000 or not whole", () => {
    expect(isellUpdateValidator.safeParse({ params: { id: ORG }, body: {} }).success).toBe(false);
    expect(isellUpdateValidator.safeParse({ params: { id: ORG }, body: { vaultLabel: "x".repeat(81) } }).success).toBe(false);
    for (const dailyCap of [0, 1001, 1.5, "200"]) expect(isellUpdateValidator.safeParse({ params: { id: ORG }, body: { dailyCap } }).success).toBe(false);
  });
});

describe("isellPauseValidator", () => {
  it("accepts the six pause reasons only (the platform bot still reports wrong_agency as a bad login)", () => {
    for (const reason of ["needs_mfa", "bad_login", "captcha", "locked", "site_changed", "wrong_agency"]) expect(isellPauseValidator.safeParse({ params: { id: ORG }, body: { reason } }).success).toBe(true);
    for (const reason of ["other", ""]) expect(isellPauseValidator.safeParse({ params: { id: ORG }, body: { reason } }).success).toBe(false);
  });
});

describe("createPlatformTokenValidator", () => {
  it("needs a name of 1 to 80 characters", () => {
    expect(createPlatformTokenValidator.safeParse({ body: { name: "Platform Grok Bot" } }).success).toBe(true);
    expect(createPlatformTokenValidator.safeParse({ body: { name: "   " } }).success).toBe(false);
    expect(createPlatformTokenValidator.safeParse({ body: { name: "x".repeat(81) } }).success).toBe(false);
    expect(createPlatformTokenValidator.safeParse({ body: {} }).success).toBe(false);
  });
});
