import { describe, expect, it } from "vitest";
import { archiveKeyFor, isCruisePageOnHolidaySpec, matchesDeepLink, pickMostSpecificMatch } from "./scraper-matching";
import type { ExtractionSpec } from "./extraction/extraction.types";

const row = (supplier_key: string, hostIncludes: string, pathIncludes: string) => ({
  supplier_key,
  config: { deepLink: { hostIncludes, pathIncludes } },
});
const HOST = "retailagents.tui.co.uk";
const CRUISE_PATH = "/retail/cruise/bookitineraries/Canarian-Flavours-Atlantic-Islands-101844-101848";
const HOLIDAY_PATH = "/destinations/packages";

describe("pickMostSpecificMatch", () => {
  const tui = row("tui", "tui.co.uk", "");
  const cruise = row("tui-cruise", "tui.co.uk", "/cruise/");

  it("prefers the path-specific row regardless of row order", () => {
    expect(pickMostSpecificMatch([tui, cruise], HOST, CRUISE_PATH)?.supplier_key).toBe("tui-cruise");
    expect(pickMostSpecificMatch([cruise, tui], HOST, CRUISE_PATH)?.supplier_key).toBe("tui-cruise");
  });

  it("still lets the catch-all win for paths the specific row does not match", () => {
    expect(pickMostSpecificMatch([cruise, tui], HOST, HOLIDAY_PATH)?.supplier_key).toBe("tui");
    expect(pickMostSpecificMatch([tui, cruise], HOST, HOLIDAY_PATH)?.supplier_key).toBe("tui");
  });

  it("picks the longest pathIncludes between two path-specific rows", () => {
    const broad = row("a-broad", "tui.co.uk", "/cruise/");
    const narrow = row("z-narrow", "tui.co.uk", "/retail/cruise/");
    expect(pickMostSpecificMatch([broad, narrow], HOST, CRUISE_PATH)?.supplier_key).toBe("z-narrow");
    expect(pickMostSpecificMatch([narrow, broad], HOST, CRUISE_PATH)?.supplier_key).toBe("z-narrow");
  });

  it("uses the longest hostIncludes when paths are equal", () => {
    const wide = row("a-wide", "tui.co.uk", "");
    const exact = row("z-exact", "retailagents.tui.co.uk", "");
    expect(pickMostSpecificMatch([wide, exact], HOST, HOLIDAY_PATH)?.supplier_key).toBe("z-exact");
  });

  it("breaks full ties by supplier key ascending, whatever the order", () => {
    const b = row("b", "tui.co.uk", "/cruise/");
    const a = row("a", "tui.co.uk", "/cruise/");
    expect(pickMostSpecificMatch([b, a], HOST, CRUISE_PATH)?.supplier_key).toBe("a");
    expect(pickMostSpecificMatch([a, b], HOST, CRUISE_PATH)?.supplier_key).toBe("a");
  });

  it("never matches a different host, even with a matching path", () => {
    expect(pickMostSpecificMatch([cruise, tui], "www.example.com", CRUISE_PATH)).toBeUndefined();
  });

  it("ignores rows with an empty, missing or malformed deepLink", () => {
    const rows = [
      { supplier_key: "none", config: {} },
      { supplier_key: "null", config: null },
      { supplier_key: "blank-host", config: { deepLink: { hostIncludes: "", pathIncludes: "" } } },
      { supplier_key: "no-host", config: { deepLink: { pathIncludes: "/cruise/" } } },
      tui,
    ];
    expect(pickMostSpecificMatch(rows, HOST, CRUISE_PATH)?.supplier_key).toBe("tui");
    expect(pickMostSpecificMatch(rows.slice(0, 4), HOST, CRUISE_PATH)).toBeUndefined();
  });

  it("treats a missing pathIncludes as a catch-all", () => {
    expect(matchesDeepLink({ hostIncludes: "tui.co.uk" } as never, HOST, "/x")).toBe(true);
  });
});

describe("archiveKeyFor", () => {
  it("keeps the legacy host-only key for a catch-all supplier", () => {
    expect(archiveKeyFor({ hostIncludes: "tui.co.uk", pathIncludes: "" })).toBe("tui.co.uk");
  });
  it("scopes a path-specific supplier by host and path", () => {
    expect(archiveKeyFor({ hostIncludes: "tui.co.uk", pathIncludes: "/cruise/" })).toBe("tui.co.uk|/cruise/");
  });
  it("is empty without a host (nothing is archived)", () => {
    expect(archiveKeyFor(undefined)).toBe("");
    expect(archiveKeyFor({ hostIncludes: "", pathIncludes: "/x/" })).toBe("");
  });
});

describe("isCruisePageOnHolidaySpec", () => {
  const holiday = { version: 1, fields: {}, packageType: "package-holiday" } as ExtractionSpec;
  it("flags a cruise path read by a package-holiday spec", () => {
    expect(isCruisePageOnHolidaySpec(holiday, `https://${HOST}${CRUISE_PATH}?x=1`)).toBe(true);
  });
  it("does not flag holiday paths, cruise specs, undeclared specs or bad URLs", () => {
    expect(isCruisePageOnHolidaySpec(holiday, `https://www.tui.co.uk${HOLIDAY_PATH}?cruise=no`)).toBe(false);
    expect(isCruisePageOnHolidaySpec({ ...holiday, packageType: "cruise" }, `https://${HOST}${CRUISE_PATH}`)).toBe(false);
    expect(isCruisePageOnHolidaySpec({ version: 1, fields: {} } as ExtractionSpec, `https://${HOST}${CRUISE_PATH}`)).toBe(false);
    expect(isCruisePageOnHolidaySpec(holiday, "not a url")).toBe(false);
  });
});
