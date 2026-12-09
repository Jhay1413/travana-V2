import { describe, expect, it } from "vitest";
import { isNoOrganisation } from "./no-organisation";

const failure = (status: number, code?: string, message = "Request failed") =>
  Object.assign(new Error(message), { status, code });

describe("isNoOrganisation", () => {
  it("is true for a 403 with the code or the message", () => {
    expect(isNoOrganisation(failure(403, "NO_ORGANISATION"))).toBe(true);
    expect(isNoOrganisation(failure(403, undefined, "Organisation context required"))).toBe(true);
    expect(isNoOrganisation(failure(403, undefined, "No organisation context"))).toBe(true);
    expect(isNoOrganisation(failure(403, undefined, "No organization context"))).toBe(true);
    expect(isNoOrganisation(failure(403, undefined, "Organization context required"))).toBe(true);
  });
  it("is false for other 403s, other statuses and non-errors", () => {
    expect(isNoOrganisation(failure(403, "ORG_SUSPENDED"))).toBe(false);
    expect(isNoOrganisation(failure(500, "NO_ORGANISATION"))).toBe(false);
    expect(isNoOrganisation(null)).toBe(false);
    expect(isNoOrganisation(undefined)).toBe(false);
  });
});
