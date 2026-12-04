import { describe, expect, it } from "vitest";
import { legacyDealRedirectUrl } from "./legacy-deal-redirect";

describe("legacyDealRedirectUrl", () => {
  it("builds the holiday deep link for each kind", () => {
    expect(legacyDealRedirectUrl("quote", "q1", "c1")).toBe("/clients/c1?holiday=quote:q1");
    expect(legacyDealRedirectUrl("booking", "b1", "c1")).toBe("/clients/c1?holiday=booking:b1");
    expect(legacyDealRedirectUrl("enquiry", "e1", "c1")).toBe("/clients/c1?holiday=enquiry:e1");
  });

  it("keeps other query params but never a stale holiday", () => {
    expect(legacyDealRedirectUrl("quote", "q1", "c1", "?tab=notes&holiday=quote:zzz")).toBe("/clients/c1?holiday=quote:q1&tab=notes");
    expect(legacyDealRedirectUrl("quote", "q1", "c1", "tab=notes")).toBe("/clients/c1?holiday=quote:q1&tab=notes");
  });

  it("returns null when there is no client or no deal id", () => {
    expect(legacyDealRedirectUrl("quote", "q1", null)).toBeNull();
    expect(legacyDealRedirectUrl("quote", "q1", undefined)).toBeNull();
    expect(legacyDealRedirectUrl("quote", "", "c1")).toBeNull();
  });
});
