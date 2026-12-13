import { describe, it, expect } from "vitest";
import { SKIP_REASON_TEXT } from "../customer-messaging/customer-messaging.reasons";
import { FAILED_SKIP_REASONS, SKIP_REASON_IS_FAILURE } from "./channels-activity.reasons";

describe("SKIP_REASON_IS_FAILURE", () => {
  it("classifies exactly the reasons the customer-messaging module can store (a new reason fails here until it is classified)", () => {
    expect(Object.keys(SKIP_REASON_IS_FAILURE).sort()).toEqual(Object.keys(SKIP_REASON_TEXT).sort());
  });

  it("holds only booleans", () => {
    for (const value of Object.values(SKIP_REASON_IS_FAILURE)) expect(typeof value).toBe("boolean");
  });

  it("treats provider, connection, template, credit and setup problems as failures", () => {
    for (const r of ["send_failed", "not_connected", "needs_reconnect", "no_channel", "no_template", "no_credit", "not_configured"]) {
      expect(SKIP_REASON_IS_FAILURE[r as keyof typeof SKIP_REASON_IS_FAILURE]).toBe(true);
    }
  });

  it("treats intentional skips as not failures", () => {
    for (const r of ["held_quiet_hours", "duplicate", "switched_off", "opted_out", "no_phone", "fully_paid", "org_suspended", "capped"]) {
      expect(SKIP_REASON_IS_FAILURE[r as keyof typeof SKIP_REASON_IS_FAILURE]).toBe(false);
    }
  });

  it("FAILED_SKIP_REASONS lists the true entries only, and never an unknown code", () => {
    expect([...FAILED_SKIP_REASONS].sort()).toEqual(Object.entries(SKIP_REASON_IS_FAILURE).filter(([, v]) => v).map(([k]) => k).sort());
    expect(FAILED_SKIP_REASONS).not.toContain("some_new_reason");
  });
});
