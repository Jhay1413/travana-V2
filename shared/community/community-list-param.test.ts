import { describe, it, expect } from "vitest";
import { escapeListValue, joinListParam, splitListParam, unescapeListValue } from "./community-list-param";

describe("escapeListValue / unescapeListValue", () => {
  it("escapes a comma and a backslash, and undoes it", () => {
    expect(escapeListValue("Majorca, Alcudia")).toBe("Majorca\\, Alcudia");
    expect(escapeListValue("a\\b")).toBe("a\\\\b");
    expect(unescapeListValue("Majorca\\, Alcudia")).toBe("Majorca, Alcudia");
    expect(unescapeListValue("a\\\\b")).toBe("a\\b");
  });
  it("leaves a stray backslash alone", () => {
    expect(unescapeListValue("a\\nb")).toBe("a\\nb");
  });
});

describe("splitListParam", () => {
  it("splits on plain commas and trims", () => {
    expect(splitListParam("med, car ,usa")).toEqual(["med", "car", "usa"]);
  });
  it("keeps an escaped comma inside its value", () => {
    expect(splitListParam("Majorca\\, Alcudia,Crete")).toEqual(["Majorca, Alcudia", "Crete"]);
  });
  it("reads a double backslash as one backslash, so a comma after it is still a separator", () => {
    expect(splitListParam("a\\\\,b")).toEqual(["a\\", "b"]);
    expect(splitListParam("a\\\\\\,b")).toEqual(["a\\,b"]);
  });
  it("drops blanks and handles an empty string", () => {
    expect(splitListParam("")).toEqual([]);
    expect(splitListParam(",, a ,")).toEqual(["a"]);
  });
});

describe("joinListParam", () => {
  it("joins escaped values and drops blanks", () => {
    expect(joinListParam(["Majorca, Alcudia", "Crete", " "])).toBe("Majorca\\, Alcudia,Crete");
    expect(joinListParam([])).toBe("");
  });
  it("round-trips any values (commas, backslashes, mixes)", () => {
    const samples = [
      ["Majorca, Alcudia", "Crete"],
      ["a\\", "b"],
      ["a\\,b", "c,d,e", "\\\\", ","],
      ["Costa del Sol, Spain", "St. Lucia", "x\\y,z"],
      ["No flights"],
    ];
    for (const values of samples) {
      const cleaned = values.map((v) => v.trim()).filter(Boolean);
      expect(splitListParam(joinListParam(values))).toEqual(cleaned);
    }
  });
});
