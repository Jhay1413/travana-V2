import { describe, it, expect } from "vitest";
import { LOCK_WAIT_SECONDS, mapLockTimeout } from "./billing-lock-timeout";

describe("mapLockTimeout", () => {
  it("a Postgres lock_not_available (55P03) becomes a retryable 409 BILLING_BUSY", () => {
    const mapped = mapLockTimeout(Object.assign(new Error("canceling statement due to lock timeout"), { code: "55P03" }));
    expect(mapped).toMatchObject({ statusCode: 409, code: "BILLING_BUSY", message: "Another billing change is in progress, try again." });
  });

  it("also when the driver wraps it (the code is on the cause)", () => {
    const wrapped = Object.assign(new Error("Failed query"), { cause: Object.assign(new Error("lock timeout"), { code: "55P03" }) });
    expect(mapLockTimeout(wrapped)).toMatchObject({ statusCode: 409, code: "BILLING_BUSY" });
  });

  it("any other error, and non-errors, pass through unchanged", () => {
    const other = Object.assign(new Error("deadlock"), { code: "40P01" });
    expect(mapLockTimeout(other)).toBe(other);
    expect(mapLockTimeout(null)).toBeNull();
    expect(mapLockTimeout("x")).toBe("x");
  });

  it("the wait is bounded at ten seconds", () => {
    expect(LOCK_WAIT_SECONDS).toBe(10);
  });
});
