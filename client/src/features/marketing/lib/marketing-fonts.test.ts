import { describe, expect, it, vi } from "vitest";
import { loadMarketingFonts } from "./marketing-fonts";

describe("marketing fonts", () => {
  it("bundles exactly the design's two families and weights", async () => {
    const src = String((await import("./marketing-fonts?raw")).default);
    const files = [...src.matchAll(/@fontsource\/([a-z-]+)\/([0-9]+)\.css/g)].map((m) => `${m[1]} ${m[2]}`);
    expect(files).toEqual(["montserrat 500", "montserrat 600", "montserrat 700", "montserrat 800", "inter 400", "inter 500", "inter 600", "inter 700"]);
    expect(src).not.toMatch(/googleapis|gstatic/);
  });

  it("loads once", () => {
    const load = vi.fn(() => Promise.resolve());
    loadMarketingFonts(load);
    loadMarketingFonts(load);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
