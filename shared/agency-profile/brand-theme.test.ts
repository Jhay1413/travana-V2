import { describe, it, expect } from "vitest";
import { contrastRatio } from "../color";
import { buildBrandTheme, contrastLabel, DEFAULT_BRAND_COLOURS } from "./brand-theme";

describe("buildBrandTheme", () => {
  it("falls back to the Hub defaults for missing or invalid values", () => {
    const theme = buildBrandTheme({ main: "blue", button: null, text: "#12", headingFont: "comic" });
    expect(theme.main.hex).toBe(DEFAULT_BRAND_COLOURS.main);
    expect(theme.button.hex).toBe(DEFAULT_BRAND_COLOURS.button);
    expect(theme.text.hex).toBe(DEFAULT_BRAND_COLOURS.text);
    expect(theme.headingFont).toBeNull();
  });

  it("keeps valid choices and gives HSL triples", () => {
    const theme = buildBrandTheme({ main: "#FF0000", button: "#00ff00", text: "#000000", headingFont: "inter" });
    expect(theme.main).toEqual({ hex: "#ff0000", hsl: "0.0 100.0% 50.0%" });
    expect(theme.text.hex).toBe("#000000");
    expect(theme.headingFont).toBe("inter");
  });

  it("drops a text colour that is hard to read on white", () => {
    expect(buildBrandTheme({ text: "#cccccc" }).text.hex).toBe(DEFAULT_BRAND_COLOURS.text);
  });

  it("keeps foregrounds readable on any main and button colour, mid tones included", () => {
    for (const hex of ["#ffffff", "#000000", "#777777", "#808080", "#f59e0b", "#2d4262", "#ff0000"]) {
      const theme = buildBrandTheme({ main: hex, button: hex });
      expect(contrastRatio(hex, theme.mainForeground.hex)!, hex).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hex, theme.buttonForeground.hex)!, hex).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("contrastLabel", () => {
  it("uses the design's thresholds and words", () => {
    expect(contrastLabel(4.5)).toBe("Easy to read");
    expect(contrastLabel(4.49)).toBe("OK for big text only");
    expect(contrastLabel(3)).toBe("OK for big text only");
    expect(contrastLabel(2.99)).toBe("Hard to read: pick a darker or lighter shade");
  });
});
