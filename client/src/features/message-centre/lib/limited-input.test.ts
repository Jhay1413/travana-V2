import { describe, expect, it } from "vitest";
import { counterText, limitText } from "./limited-input";

describe("limitText", () => {
  it("leaves short text alone and stops at the limit", () => {
    expect(limitText("Hello", 60)).toBe("Hello");
    expect(limitText("abcdef", 3)).toBe("abc");
  });
  it("does not leave half an emoji at the cut", () => {
    expect(limitText("ab😀", 3)).toBe("ab");
  });
});

describe("counterText", () => {
  it("formats the counter", () => {
    expect(counterText(42, 60)).toBe("42 of 60");
    expect(counterText(1500, 1024, "characters")).toBe("1,500 of 1,024 characters");
  });
});
