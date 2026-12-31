import { describe, expect, it } from "vitest";
import { parseList, regionColours, regionTileModels, toggleValue } from "./facets";

describe("post board facets", () => {
  it("parses an escaped list, dropping repeats", () => {
    expect(parseList("Majorca\\, Alcudia,Spain,Spain")).toEqual(["Majorca, Alcudia", "Spain"]);
    expect(parseList(null)).toEqual([]);
  });

  it("toggles a value", () => {
    expect(toggleValue(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleValue(["a", "b"], "a")).toEqual(["b"]);
  });

  it("adds the posts without a type to All types only", () => {
    const tiles = regionTileModels([{ key: "med", label: "Mediterranean", count: 2 }], ["med"], 3);
    expect(tiles.map((t) => [t.key, t.count, t.on])).toEqual([["all", 5, false], ["med", 2, true]]);
  });

  it("colours an unknown type as Other", () => {
    expect(regionColours("nope")).toEqual(regionColours("other"));
  });
});
