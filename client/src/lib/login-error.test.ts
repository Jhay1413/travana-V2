import { describe, expect, it } from "vitest";
import { emailNotVerifiedTarget } from "./login-error";

describe("emailNotVerifiedTarget", () => {
  it("uses the email the server reports", () => {
    const err = { code: "EMAIL_NOT_VERIFIED", data: { email: "a+b@x.com" } };
    expect(emailNotVerifiedTarget(err, "typed@x.com")).toBe("/verify-email?email=a%2Bb%40x.com");
  });

  it("falls back to the typed email", () => {
    expect(emailNotVerifiedTarget({ code: "EMAIL_NOT_VERIFIED" }, "typed@x.com")).toBe("/verify-email?email=typed%40x.com");
    expect(emailNotVerifiedTarget({ code: "EMAIL_NOT_VERIFIED", data: { email: 5 } }, "typed@x.com")).toBe("/verify-email?email=typed%40x.com");
  });

  it("ignores every other error", () => {
    expect(emailNotVerifiedTarget({ code: "INVALID_CREDENTIALS" }, "a@x.com")).toBeNull();
    expect(emailNotVerifiedTarget(new Error("boom"), "a@x.com")).toBeNull();
    expect(emailNotVerifiedTarget(null, "a@x.com")).toBeNull();
    expect(emailNotVerifiedTarget("EMAIL_NOT_VERIFIED", "a@x.com")).toBeNull();
  });
});
