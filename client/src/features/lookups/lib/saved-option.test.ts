import { describe, expect, it } from "vitest";
import { withSavedOption } from "./saved-option";

const OPTIONS = [
  { value: "r1", label: "Double room" },
  { value: "r2", label: "Suite" },
];

describe("withSavedOption", () => {
  it("leaves the list alone when nothing is saved", () => {
    expect(withSavedOption(OPTIONS, "")).toBe(OPTIONS);
    expect(withSavedOption(OPTIONS, null)).toBe(OPTIONS);
    expect(withSavedOption(OPTIONS, "   ")).toBe(OPTIONS);
  });

  it("leaves the list alone when the saved value is an option, by id or by name ignoring case", () => {
    expect(withSavedOption(OPTIONS, "r2")).toBe(OPTIONS);
    expect(withSavedOption(OPTIONS, "double ROOM")).toBe(OPTIONS);
  });

  it("adds saved text that is not in the list so it still shows", () => {
    expect(withSavedOption(OPTIONS, "Garden villa")).toEqual([{ value: "Garden villa", label: "Garden villa" }, ...OPTIONS]);
  });
});
