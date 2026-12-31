import { describe, expect, it, vi } from "vitest";
import { createFontLoader, type FontSet } from "./portal-fonts";

const fakes = () => ({
  base: vi.fn(() => Promise.resolve()),
  poppins: vi.fn(() => Promise.resolve()),
  inter: vi.fn(() => Promise.resolve()),
  montserrat: vi.fn(() => Promise.resolve()),
  "playfair-display": vi.fn(() => Promise.resolve()),
}) satisfies Record<FontSet, () => Promise<unknown>>;

describe("portal fonts", () => {
  it("imports each chosen font once", () => {
    const imports = fakes();
    const load = createFontLoader(imports);
    load("inter");
    load("inter");
    load("poppins");
    expect(imports.inter).toHaveBeenCalledTimes(1);
    expect(imports.poppins).toHaveBeenCalledTimes(1);
    expect(imports.base).not.toHaveBeenCalled();
    expect(imports.montserrat).not.toHaveBeenCalled();
  });

  it("imports nothing when the agency has no heading font", () => {
    const imports = fakes();
    createFontLoader(imports)(null);
    for (const importer of Object.values(imports)) expect(importer).not.toHaveBeenCalled();
  });

  it("tries again after a failed download", async () => {
    const imports = fakes();
    imports.inter.mockImplementationOnce(() => Promise.reject(new Error("offline")));
    const load = createFontLoader(imports);
    load("inter");
    await new Promise((resolve) => setTimeout(resolve, 0));
    load("inter");
    expect(imports.inter).toHaveBeenCalledTimes(2);
  });

  it("bundles the reference's Cormorant Garamond and Jost weights and never asks Google", async () => {
    const src = String((await import("./portal-fonts?raw")).default);
    const base = src.slice(src.indexOf("base: ()"), src.indexOf("poppins: ()"));
    const files = [...base.matchAll(/@fontsource\/((?:cormorant-garamond|jost)\/[0-9a-z-]+)\.css/g)].map((m) => m[1]);
    expect(files).toEqual([
      "cormorant-garamond/300",
      "cormorant-garamond/400",
      "cormorant-garamond/500",
      "cormorant-garamond/300-italic",
      "cormorant-garamond/400-italic",
      "jost/300",
      "jost/400",
      "jost/500",
    ]);
    expect(src).not.toMatch(/googleapis|gstatic/);
  });
});
