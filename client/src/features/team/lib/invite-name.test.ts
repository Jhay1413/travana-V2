import { describe, expect, it } from "vitest";
import { splitName } from "./invite-name";

describe("splitName", () => {
  it("splits first word from the rest", () => {
    expect(splitName("Priya Shah")).toEqual({ firstName: "Priya", lastName: "Shah" });
    expect(splitName("Mary Ann van der Berg")).toEqual({ firstName: "Mary", lastName: "Ann van der Berg" });
  });
  it("handles a single word", () => {
    expect(splitName("Cher")).toEqual({ firstName: "Cher", lastName: "" });
  });
  it("ignores extra spaces", () => {
    expect(splitName("  Priya   Shah  ")).toEqual({ firstName: "Priya", lastName: "Shah" });
  });
  it("handles blank input", () => {
    expect(splitName("   ")).toEqual({ firstName: "", lastName: "" });
  });
});
