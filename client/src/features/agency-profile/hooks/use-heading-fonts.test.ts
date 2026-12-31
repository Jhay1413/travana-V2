import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAllHeadingFonts, useHeadingFont } from "./use-heading-fonts";

const { loadHeadingFont, useEffect } = vi.hoisted(() => ({
  loadHeadingFont: vi.fn(),
  // No DOM here: run the effect straight away and keep its dependencies for the assertion.
  useEffect: vi.fn((effect: () => void, _deps: unknown[]) => effect()),
}));
vi.mock("react", () => ({ useEffect }));
vi.mock("@/features/portal", () => ({ loadHeadingFont }));

describe("heading fonts on the business profile", () => {
  beforeEach(() => vi.clearAllMocks());

  it("loads the chosen font, again only when the choice changes", () => {
    useHeadingFont("inter");
    expect(loadHeadingFont).toHaveBeenCalledExactlyOnceWith("inter");
    expect(useEffect.mock.calls[0][1]).toEqual(["inter"]);
  });

  it("passes no choice through, which the loader ignores", () => {
    useHeadingFont(null);
    expect(loadHeadingFont).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("loads all four once for the font buttons", () => {
    useAllHeadingFonts();
    expect(loadHeadingFont.mock.calls).toEqual([["poppins"], ["inter"], ["montserrat"], ["playfair-display"]]);
    expect(useEffect.mock.calls[0][1]).toEqual([]);
  });
});
