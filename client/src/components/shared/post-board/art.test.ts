import { describe, expect, it } from "vitest";
import { postArtStyle } from "./art";

describe("postArtStyle", () => {
  it("puts the photo under the dark shade", () => {
    const style = postArtStyle("/a b.jpg", ["#000000", "#ffffff"]);
    expect(String(style.backgroundImage)).toContain('url("/a%20b.jpg")');
    expect(String(style.backgroundImage)).toContain("linear-gradient(180deg");
  });

  it("falls back to the colour gradient", () => {
    expect(String(postArtStyle(null, ["#000000", "#ffffff"]).background)).toContain("linear-gradient(135deg, #000000, #ffffff)");
  });
});
