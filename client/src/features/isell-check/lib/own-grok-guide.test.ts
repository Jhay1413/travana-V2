import { describe, expect, it } from "vitest";
import { OWN_VAULT_ENTRY_NAME, TRAVANA_SUPPORT_EMAIL, ownGrokConnected, ownGrokPrompt, requestPlatformMailto } from "./own-grok-guide";

describe("ownGrokConnected", () => {
  it("is false with no tokens, or tokens Grok has never used", () => {
    expect(ownGrokConnected(undefined)).toBe(false);
    expect(ownGrokConnected([])).toBe(false);
    expect(ownGrokConnected([{ revokedAt: null, lastUsedAt: null }])).toBe(false);
  });

  it("ignores a revoked token even if it was used", () => {
    expect(ownGrokConnected([{ revokedAt: "2026-12-01T10:00:00Z", lastUsedAt: "2026-11-30T10:00:00Z" }])).toBe(false);
  });

  it("is true once a working token has been used", () => {
    expect(
      ownGrokConnected([
        { revokedAt: "2026-12-01T10:00:00Z", lastUsedAt: "2026-11-30T10:00:00Z" },
        { revokedAt: null, lastUsedAt: "2026-12-20T07:00:00Z" },
      ]),
    ).toBe(true);
  });
});

describe("requestPlatformMailto", () => {
  it("addresses Travana support with a subject and fills the agency name", () => {
    const href = requestPlatformMailto("Sunny Travel");
    expect(href.startsWith(`mailto:${TRAVANA_SUPPORT_EMAIL}?subject=`)).toBe(true);
    const body = decodeURIComponent(href.split("&body=")[1]);
    expect(body).toContain("Agency name: Sunny Travel");
    expect(body).toContain("Travana's own Grok Bot");
  });

  it("never asks for the password in the email", () => {
    const body = decodeURIComponent(requestPlatformMailto().split("&body=")[1]).toLowerCase();
    expect(body).toContain("not put the password in this email");
    expect(body).not.toMatch(/password:\s*$/m);
  });
});

describe("ownGrokPrompt", () => {
  const prompt = ownGrokPrompt();

  it("uses the agency tools, not the platform ones", () => {
    expect(prompt).toContain("list_pending_checks");
    expect(prompt).toContain("submit_booking_checks_batch");
    expect(prompt).not.toContain("list_platform_jobs");
    expect(prompt).not.toContain("submit_platform_checks");
  });

  it("names the vault entry the guide tells the owner to create, and stays read only", () => {
    expect(prompt).toContain(`"${OWN_VAULT_ENTRY_NAME}"`);
    expect(prompt).toContain("READ ONLY");
    expect(prompt).toContain("Never write, pay, edit or cancel");
  });

  it("reads ONLY the Overview tab and sends the overview payload", () => {
    expect(prompt).toContain("Overview tab");
    expect(prompt).toContain("\"scope\":\"overview\"");
    expect(prompt).toContain("Do NOT open Package Detail, Passengers, Contact, Costings or Receipts");
    expect(prompt).toContain("amount_paid");
    expect(prompt).toContain("deposit_method");
    expect(prompt).toContain("deposit_date");
    expect(prompt).toContain("Never guess");
    expect(prompt).not.toContain("direct_debit");
    expect(prompt).not.toContain("IATA");
  });

  it("forbids personal data in flags and secrets anywhere", () => {
    expect(prompt).toContain("must NEVER include names, dates of birth, email addresses or phone numbers");
    expect(prompt).toContain("Never type, read out, print or repeat a password");
  });
});
