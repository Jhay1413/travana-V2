import { describe, expect, it } from "vitest";
import { platformGrokPrompt, platformMcpUrl } from "./platform-prompt";

describe("platformGrokPrompt", () => {
  const prompt = platformGrokPrompt();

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

  it("keeps the safety rules, the agency handling and the job ids", () => {
    expect(prompt).toContain("READ ONLY");
    expect(prompt).toContain("Never write, pay, edit or cancel");
    expect(prompt).toContain("EXACTLY agency.vault_label");
    expect(prompt).toContain("Never type, read out, print or repeat a password");
    for (const problem of ["wrong_agency", "needs_mfa", "bad_login", "captcha"]) expect(prompt).toContain(problem);
    expect(prompt).toContain("One agency at a time");
    expect(prompt).toContain("submit_platform_checks");
    expect(prompt).toContain("Never invent or reuse job ids");
    expect(prompt).toContain("must NEVER include names, dates of birth, email addresses or phone numbers");
  });

  it("builds the connector address without a double slash", () => {
    expect(platformMcpUrl("https://app.travana.com/")).toBe("https://app.travana.com/api/v2/isell/mcp");
  });
});
