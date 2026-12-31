import { describe, expect, it } from "vitest";
import { contrastRatio, hexToHslTriple } from "@shared/color";
import { portalThemeVars, readableShade } from "./portal-theme-vars";

const none = { main: null, button: null, text: null, headingFont: null };

describe("portalThemeVars", () => {
  it("sets nothing without a theme, or with an empty one", () => {
    expect(portalThemeVars(null)).toEqual({});
    expect(portalThemeVars(none)).toEqual({});
  });

  it("maps the main colour to navy and primary, with a deeper shade and white on it", () => {
    const vars = portalThemeVars({ ...none, main: "#123a5c" });
    expect(vars["--portal-navy"]).toBe(hexToHslTriple("#123a5c"));
    expect(vars["--primary"]).toBe(vars["--portal-navy"]);
    expect(vars["--primary-foreground"]).toBe(hexToHslTriple("#ffffff"));
    expect(vars["--portal-navy-deep"]).toBeDefined();
    expect(vars["--accent"]).toBeUndefined();
  });

  it("deepens a main colour too pale to read on the portal's light backgrounds", () => {
    const safe = readableShade("#ffe27a", "#efe3d3", 0);
    expect(contrastRatio(safe, "#efe3d3")).toBeGreaterThanOrEqual(4.5);
    expect(portalThemeVars({ ...none, main: "#ffe27a" })["--portal-navy"]).toBe(hexToHslTriple(safe));
  });

  it("maps the button colour to amber, accent and ring, with a readable foreground", () => {
    const vars = portalThemeVars({ ...none, button: "#ffe27a" });
    expect(vars["--portal-amber"]).toBe(hexToHslTriple("#ffe27a"));
    expect(vars["--accent"]).toBe(vars["--portal-amber"]);
    expect(vars["--ring"]).toBe(vars["--portal-amber"]);
    expect(vars["--accent-foreground"]).toBe(hexToHslTriple("#1b2433"));
    expect(vars["--portal-navy"]).toBeUndefined();
  });

  it("applies a readable text colour and ignores one too pale", () => {
    expect(portalThemeVars({ ...none, text: "#222222" })["--foreground"]).toBeDefined();
    expect(portalThemeVars({ ...none, text: "#eeeeee" })).toEqual({});
  });

  it("puts the heading font on the headings' token", () => {
    expect(portalThemeVars({ ...none, headingFont: "playfair-display" })["--portal-font-serif"]).toContain("Playfair Display");
  });
});
