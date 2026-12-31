import { describe, it, expect } from "vitest";
import { canContinueInterests, canSaveInterests, selectionText, shouldForceInterests, shouldOfferInterests, toggleId } from "./interests";

describe("toggleId", () => {
  it("adds, then removes, without changing the original", () => {
    const empty = new Set<string>();
    const one = toggleId(empty, "a");
    expect([...one]).toEqual(["a"]);
    expect(empty.size).toBe(0);
    expect(toggleId(one, "a").size).toBe(0);
    expect([...toggleId(one, "b")]).toEqual(["a", "b"]);
  });
});

describe("canSaveInterests / selectionText", () => {
  it("needs one interest and no save in flight", () => {
    expect(canSaveInterests(0, false)).toBe(false);
    expect(canSaveInterests(1, true)).toBe(false);
    expect(canSaveInterests(2, false)).toBe(true);
  });

  it("says what to do, or how many are chosen", () => {
    expect(selectionText(0)).toBe("Select at least one interest to continue");
    expect(selectionText(3)).toBe("3 selected");
  });
});

describe("shouldForceInterests", () => {
  it("sends a customer with no interests only when there are some to choose", () => {
    expect(shouldForceInterests(false, 3)).toBe(true);
    expect(shouldForceInterests(false, 0)).toBe(false);
    expect(shouldForceInterests(true, 3)).toBe(false);
  });

  it("sends nobody while either answer is unknown", () => {
    expect(shouldForceInterests(undefined, 3)).toBe(false);
    expect(shouldForceInterests(false, undefined)).toBe(false);
  });
});

describe("shouldOfferInterests", () => {
  it("hides the links only when the list has loaded and is empty", () => {
    expect(shouldOfferInterests(0)).toBe(false);
    expect(shouldOfferInterests(3)).toBe(true);
  });

  it("keeps them while the list is loading or could not load", () => {
    expect(shouldOfferInterests(undefined)).toBe(true);
  });
});

describe("canContinueInterests", () => {
  it("lets the customer move on when there is nothing to choose", () => {
    expect(canContinueInterests(0, 0, false)).toBe(true);
    expect(canContinueInterests(0, 0, true)).toBe(false);
  });

  it("still needs a pick when there are interests", () => {
    expect(canContinueInterests(2, 0, false)).toBe(false);
    expect(canContinueInterests(2, 1, false)).toBe(true);
  });
});
