import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scryptSync } from "crypto";
import { deriveSubkey } from "./encryption";

describe("deriveSubkey", () => {
  const original = process.env.EMAIL_ENCRYPTION_KEY;
  beforeEach(() => {
    process.env.EMAIL_ENCRYPTION_KEY = "unit-test-secret";
  });
  afterEach(() => {
    if (original === undefined) delete process.env.EMAIL_ENCRYPTION_KEY;
    else process.env.EMAIL_ENCRYPTION_KEY = original;
  });

  it("is deterministic per purpose", () => {
    expect(deriveSubkey("a").equals(deriveSubkey("a"))).toBe(true);
  });

  it("differs between purposes", () => {
    expect(deriveSubkey("a").equals(deriveSubkey("b"))).toBe(false);
  });

  it("never equals the raw encryption key", () => {
    const raw = scryptSync("unit-test-secret", "email_account_salt", 32);
    expect(deriveSubkey("a").equals(raw)).toBe(false);
    expect(deriveSubkey("a").length).toBe(32);
  });

  it("is cached per purpose but follows a changed secret, and returns copies", () => {
    const first = deriveSubkey("a");
    first.fill(0); // mutating a returned copy must not poison the cache
    expect(deriveSubkey("a").equals(first)).toBe(false);
    const before = deriveSubkey("a");
    process.env.EMAIL_ENCRYPTION_KEY = "another-secret";
    expect(deriveSubkey("a").equals(before)).toBe(false);
  });

  it("throws when the secret is missing", () => {
    delete process.env.EMAIL_ENCRYPTION_KEY;
    expect(() => deriveSubkey("a")).toThrow();
  });
});
