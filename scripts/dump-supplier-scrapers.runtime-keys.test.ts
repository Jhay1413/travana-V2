import { describe, expect, it } from "vitest";
import { omitRuntimeConfigKeys, RUNTIME_CONFIG_KEYS } from "./dump-supplier-scrapers.runtime-keys";

describe("dump-supplier-scrapers runtime keys", () => {
  it("strips aiEmpty and every repair bookkeeping key but keeps the spec and everything else", () => {
    const config = {
      adapterType: "dom",
      extraction: { version: 1, fields: { sales_price: { regex: "x", origin: "picked", backup: { regex: "y", origin: "ai-repaired" } } } },
      repairCandidates: { a: [] },
      repairedFields: { a: {} },
      repairRejected: { a: [] },
      repairRollbacks: { a: [] },
      aiEmpty: { no_of_nights: { streak: 3, pageKeys: ["h"], lastAt: "t" } },
    };
    const out = omitRuntimeConfigKeys(config) as Record<string, unknown>;
    expect(Object.keys(out).sort()).toEqual(["adapterType", "extraction"]);
    expect(out.extraction).toEqual(config.extraction); // a backup inside the spec is part of the spec
    expect(RUNTIME_CONFIG_KEYS).toContain("aiEmpty");
  });

  it("passes non-objects through", () => {
    expect(omitRuntimeConfigKeys(null)).toBeNull();
    expect(omitRuntimeConfigKeys([1])).toEqual([1]);
  });
});
