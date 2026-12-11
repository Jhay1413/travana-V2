import { describe, it, expect, vi } from "vitest";

vi.mock("../user/user.repository", () => ({ userRepository: { findById: vi.fn() } }));
vi.mock("../organization/organization.repository", () => ({ organizationRepository: { findById: vi.fn() } }));
vi.mock("./whatsapp-templates.repository", () => ({ whatsappTemplatesRepository: { send: vi.fn() } }));

import { resolveVariableValues } from "./whatsapp-delivery.service";

describe("resolveVariableValues quote_valid_until", () => {
  const variables = { "1": { source: "quote_valid_until" as const } };
  it("fills the formatted end date", async () => {
    expect(await resolveVariableValues(variables, { orgId: "o1", clientFirstName: "Ann", quoteValidUntil: "21 December 2026" }))
      .toEqual({ "1": "21 December 2026" });
  });
  it("never sends an empty value when the link has no end date", async () => {
    expect(await resolveVariableValues(variables, { orgId: "o1", clientFirstName: "Ann" })).toEqual({ "1": "the date on your quote" });
    expect(await resolveVariableValues(variables, { orgId: "o1", clientFirstName: "Ann", quoteValidUntil: "  " })).toEqual({ "1": "the date on your quote" });
  });
});
