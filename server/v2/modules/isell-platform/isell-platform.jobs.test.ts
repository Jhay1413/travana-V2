import { describe, expect, it } from "vitest";
import type { PlatformJob } from "../isell-check/isell-check.types";
import { pickPlatformJobs } from "./isell-platform.jobs";

let n = 0;
function job(orgId: string, haysRef: string, over: Partial<PlatformJob> = {}): PlatformJob {
  n += 1;
  return { id: `job-${n}`, orgId, orgName: `Agency ${orgId}`, vaultLabel: `iSell - Agency ${orgId}`, dailyCap: 200, haysRef, reason: "after_booking", targetDate: "2026-12-18", firstRequestedOn: "2026-12-18", ...over };
}
const none = new Map<string, number>();

describe("pickPlatformJobs", () => {
  it("returns the job id, HAY ref, reason and date grouped under the agency's name and vault label, and nothing else", () => {
    const out = pickPlatformJobs([job("A", "HAY-1000001")], none, 200);
    expect(out.total).toBe(1);
    expect(out.agencies).toEqual([
      { agency: { name: "Agency A", vault_label: "iSell - Agency A" }, jobs: [{ job_id: expect.stringMatching(/^job-/), hays_ref: "HAY-1000001", reason: "after_booking", target_date: "2026-12-18" }] },
    ]);
    expect(Object.keys(out.agencies[0].jobs[0]).sort()).toEqual(["hays_ref", "job_id", "reason", "target_date"]);
  });

  it("asks once per (agency, HAY ref, reason, date): a ref shared by two bookings is one job", () => {
    const out = pickPlatformJobs([job("A", "HAY-1000001"), job("A", "HAY-1000001"), job("A", "HAY-1000001", { reason: "manual" })], none, 200);
    expect(out.total).toBe(2);
  });

  it("the same HAY ref of two different agencies is two jobs (never merged across agencies)", () => {
    const out = pickPlatformJobs([job("A", "HAY-1000001"), job("B", "HAY-1000001")], none, 200);
    expect(out.agencies.map((a) => a.agency.name)).toEqual(["Agency A", "Agency B"]);
    expect(out.total).toBe(2);
  });

  it("an agency gets at most what is left of its daily cap; at the cap it is not listed at all", () => {
    const rows = [job("A", "HAY-1000001", { dailyCap: 3 }), job("A", "HAY-1000002", { dailyCap: 3 }), job("A", "HAY-1000003", { dailyCap: 3 }), job("A", "HAY-1000004", { dailyCap: 3 }), job("B", "HAY-2000001", { dailyCap: 2 })];
    const out = pickPlatformJobs(rows, new Map([["A", 1], ["B", 2]]), 200);
    expect(out.agencies).toHaveLength(1);
    expect(out.agencies[0].agency.name).toBe("Agency A");
    expect(out.agencies[0].jobs.map((j) => j.hays_ref)).toEqual(["HAY-1000001", "HAY-1000002"]);
  });

  it("is capped at the call maximum with a fair round robin: one big agency cannot crowd the others out", () => {
    const big = Array.from({ length: 300 }, (_, i) => job("BIG", `HAY-${3000000 + i}`));
    const small = [job("S1", "HAY-4000001"), job("S2", "HAY-5000001")];
    const out = pickPlatformJobs([...big, ...small], none, 10);
    expect(out.total).toBe(10);
    const byAgency = Object.fromEntries(out.agencies.map((a) => [a.agency.name, a.jobs.length]));
    expect(byAgency["Agency S1"]).toBe(1);
    expect(byAgency["Agency S2"]).toBe(1);
    expect(byAgency["Agency BIG"]).toBe(8);
  });

  it("round robin hands out one job per agency per turn, so equal agencies get equal shares", () => {
    const rows = ["A", "B", "C"].flatMap((o) => Array.from({ length: 5 }, (_, i) => job(o, `HAY-${o === "A" ? 1 : o === "B" ? 2 : 3}00000${i}`)));
    const out = pickPlatformJobs(rows, none, 9);
    expect(out.agencies.map((a) => a.jobs.length)).toEqual([3, 3, 3]);
  });

  it("the agency that has waited longest is served first", () => {
    const out = pickPlatformJobs([job("A", "HAY-1000001", { firstRequestedOn: "2026-12-18" }), job("B", "HAY-2000001", { firstRequestedOn: "2026-12-10" })], none, 1);
    expect(out.agencies.map((a) => a.agency.name)).toEqual(["Agency B"]);
  });

  it("nothing waiting is an empty result", () => {
    expect(pickPlatformJobs([], none, 200)).toEqual({ total: 0, agencies: [] });
  });
});
