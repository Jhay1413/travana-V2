import { describe, expect, it } from "vitest";
import { hiddenItemMessage } from "./hidden-item";

const axiosError = (data: unknown) => ({ response: { data } });

describe("hiddenItemMessage", () => {
  it("returns the server message for a TRAVEL_HIDDEN 409", () => {
    expect(hiddenItemMessage(axiosError({ code: "TRAVEL_HIDDEN", message: "Costa is hidden by Super Admin and can't be used" }))).toBe(
      "Costa is hidden by Super Admin and can't be used",
    );
  });

  it("reads the error the shared axios client's interceptor rejects with (body on .data, no .response)", () => {
    const wrapped = Object.assign(new Error("Costa is hidden"), {
      status: 409,
      code: "TRAVEL_HIDDEN",
      data: { code: "TRAVEL_HIDDEN", message: "Costa is hidden by Super Admin and can't be used" },
    });
    expect(hiddenItemMessage(wrapped)).toBe("Costa is hidden by Super Admin and can't be used");
    const other = Object.assign(new Error("in use"), { status: 409, code: "IN_USE", data: { code: "IN_USE" } });
    expect(hiddenItemMessage(other)).toBeNull();
  });

  it("falls back to a generic line when the message is missing", () => {
    expect(hiddenItemMessage(axiosError({ code: "TRAVEL_HIDDEN" }))).toContain("hidden by Super Admin");
  });

  it("is null for any other error", () => {
    expect(hiddenItemMessage(axiosError({ code: "IN_USE" }))).toBeNull();
    expect(hiddenItemMessage(new Error("network"))).toBeNull();
    expect(hiddenItemMessage(null)).toBeNull();
  });
});
