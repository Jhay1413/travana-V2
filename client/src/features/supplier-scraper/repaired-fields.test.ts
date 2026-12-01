import { describe, expect, it } from "vitest";
import { summariseRepairedFields } from "./repair-candidates";

describe("summariseRepairedFields", () => {
  it("returns nothing when there is no repair state or the shape is wrong", () => {
    expect(summariseRepairedFields(undefined)).toEqual([]);
    expect(summariseRepairedFields({})).toEqual([]);
    expect(summariseRepairedFields({ repairedFields: [], repairRejected: "x" })).toEqual([]);
  });

  it("lists each auto-repaired field with its counters and never exposes rule hashes or rules", () => {
    const rows = summariseRepairedFields({
      repairedFields: {
        room_type: { promotedAt: "2028-01-02T10:00:00.000Z", successes: 4, failures: 1, previousRule: { regex: "secret-looking" } },
      },
      repairRejected: { room_type: [{ ruleHash: "aaaaaaaaaaaaaaaa", rolledBackAt: "t" }] },
    });
    expect(rows).toEqual([
      { field: "room_type", label: "Room type", promotedAt: "2028-01-02T10:00:00.000Z", onProbation: false, asBackup: false, agreements: 0, successes: 4, failures: 1, rolledBack: 1 },
    ]);
    expect(JSON.stringify(rows)).not.toContain("aaaa");
    expect(JSON.stringify(rows)).not.toContain("secret-looking");
  });

  it("reports probation state and agreements, and treats older entries as verified", () => {
    const rows = summariseRepairedFields({
      repairedFields: {
        resort: { promotedAt: "2028-01-02T10:00:00.000Z", probation: true, agreements: 2, successes: 0, failures: 0 },
        country: { promotedAt: "2028-01-02T10:00:00.000Z", successes: 1, failures: 0 },
      },
    });
    expect(rows.find((r) => r.field === "resort")).toMatchObject({ onProbation: true, agreements: 2 });
    expect(rows.find((r) => r.field === "country")).toMatchObject({ onProbation: false, agreements: 0 });
  });

  it("flags a repair that sits behind a picked rule as a backup", () => {
    const rows = summariseRepairedFields({
      repairedFields: {
        resort: { promotedAt: "2028-01-02T10:00:00.000Z", asBackup: true, probation: true, previousRule: null },
        country: { promotedAt: "2028-01-02T10:00:00.000Z" },
      },
    });
    expect(rows.find((r) => r.field === "resort")?.asBackup).toBe(true);
    expect(rows.find((r) => r.field === "country")?.asBackup).toBe(false);
  });

  it("keeps a rolled-back field visible after it is no longer repaired", () => {
    const [row] = summariseRepairedFields({ repairRejected: { resort: [{ ruleHash: "h", rolledBackAt: "t" }, { ruleHash: "i", rolledBackAt: "t" }] } });
    expect(row).toMatchObject({ field: "resort", promotedAt: null, rolledBack: 2, successes: 0, failures: 0 });
  });

  it("tolerates malformed counters and dates, and orders by label", () => {
    const rows = summariseRepairedFields({
      repairedFields: { travel_date: { promotedAt: "nope", successes: "3" }, accommodation: { promotedAt: "2028-01-01T00:00:00.000Z", successes: 1, failures: 0 } },
    });
    expect(rows.map((r) => r.field)).toEqual(["accommodation", "travel_date"]);
    expect(rows[1]).toMatchObject({ promotedAt: null, successes: 0 });
  });
});
