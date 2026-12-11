import { describe, expect, it } from "vitest";
import { anyDirty, isDirty, sameValue, withDirtyFlag } from "./dirty";

describe("isDirty", () => {
  it("is clean when the draft equals the saved copy", () => {
    expect(isDirty({ name: "a", details: ["first_name"] }, { details: ["first_name"], name: "a" })).toBe(false);
  });
  it("is dirty after a text, array or nested change", () => {
    expect(isDirty({ body: "Hi" }, { body: "Hi " })).toBe(true);
    expect(isDirty({ details: ["first_name"] }, { details: ["first_name", "destination"] })).toBe(true);
    expect(isDirty({ a: { b: 1 } }, { a: { b: 2 } })).toBe(true);
  });
  it("treats an undefined key like a missing key but not like null", () => {
    expect(sameValue({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(sameValue({ a: null }, { a: undefined })).toBe(false);
  });
  it("does not confuse arrays with objects", () => {
    expect(sameValue([], {})).toBe(false);
  });
});

describe("dirty registry", () => {
  it("adds and removes keys and reuses the set when unchanged", () => {
    const empty: ReadonlySet<string> = new Set();
    const one = withDirtyFlag(empty, "templates", true);
    expect(anyDirty(one)).toBe(true);
    expect(withDirtyFlag(one, "templates", true)).toBe(one);
    expect(anyDirty(withDirtyFlag(one, "templates", false))).toBe(false);
    expect(withDirtyFlag(empty, "quote", false)).toBe(empty);
  });
});
