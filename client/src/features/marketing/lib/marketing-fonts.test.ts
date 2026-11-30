import { describe, expect, it } from "vitest";
import { MARKETING_FONTS_HREF } from "./marketing-fonts";

describe("marketing fonts", () => {
  const families = new URL(MARKETING_FONTS_HREF).searchParams.getAll("family");

  it("requests exactly the design's two families and weights", () => {
    expect(families).toEqual(["Montserrat:wght@500;600;700;800", "Inter:wght@400;500;600;700"]);
  });
});
