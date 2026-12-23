import { describe, expect, it } from "vitest";
import { WRAP_RICH_TEXT, WRAP_TEXT } from "./text-wrap";

describe("text-wrap classes", () => {
  it("breaks unbroken text anywhere", () => {
    expect(WRAP_TEXT).toBe("[overflow-wrap:anywhere]");
  });

  it("covers links, code blocks, tables and images in rich text", () => {
    for (const part of ["[&_a]:", "[&_pre]:whitespace-pre-wrap", "[&_table]:", "[&_img]:max-w-full"]) {
      expect(WRAP_RICH_TEXT).toContain(part);
    }
    expect(WRAP_RICH_TEXT).not.toContain("break-words");
  });
});
