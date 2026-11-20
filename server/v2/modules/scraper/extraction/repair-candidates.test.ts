import { describe, expect, it } from "vitest";
import type { RepairCandidate } from "./extraction.types";
import { addCandidate, canonicaliseCapturePath, evict, MAX_KEYS, newCandidate, recordConfirmation, recordMiss, ruleIdentity } from "./repair-candidates";

const rule = { from: "text" as const, regex: "A ([a-z]+)", group: 1, origin: "ai-repaired" as const };
const keys = (n: number, m = n) => ({ captureKey: `c${n}`, orgKey: `o${m}` });
const base = (): RepairCandidate => newCandidate(rule, "label-anchored", keys(1), "2028-01-01T00:00:00.000Z");

describe("repair candidate bookkeeping", () => {
  it("starts at one confirmation holding hashes only", () => {
    expect(base()).toMatchObject({ confirmations: 1, misses: 0, captureKeys: ["c1"], orgKeys: ["o1"] });
  });

  it("counts a confirmation once per new capture+org pair", () => {
    const again = recordConfirmation(base(), keys(1), "t2");
    expect(again.confirmations).toBe(1); // same page, same agency: no inflation
    expect(again.lastSeenAt).toBe("t2");
    const newPage = recordConfirmation(again, keys(2, 1), "t3");
    expect(newPage.confirmations).toBe(2);
    const newOrg = recordConfirmation(newPage, keys(2, 2), "t4");
    expect(newOrg.confirmations).toBe(3);
    expect(newOrg.captureKeys).toEqual(["c1", "c2"]);
    expect(newOrg.orgKeys).toEqual(["o1", "o2"]);
  });

  it("counts a miss once per capture+org pair, like a confirmation", () => {
    const once = recordMiss(base(), keys(1), "t");
    expect(once.misses).toBe(1);
    expect(recordMiss(once, keys(1), "t").misses).toBe(1); // same page, same agency
    const other = recordMiss(once, keys(2, 1), "t");
    expect(other.misses).toBe(2);
    expect(other.missCaptureKeys).toEqual(["c1", "c2"]);
  });

  it("never evicts an established candidate for a newcomer with fewer confirmations", () => {
    const established = (regex: string, conf: number): RepairCandidate => ({ ...base(), rule: { ...rule, regex }, confirmations: conf, captureKeys: ["a", "b"] });
    const full = [established("a", 2), established("b", 3), established("c", 2)];
    const spam = { ...base(), rule: { ...rule, regex: "spam" }, confirmations: 1 };
    // the newcomer is the one dropped
    expect(addCandidate(full, spam).map((c) => c.rule.regex)).toEqual(["a", "b", "c"]);
    // a newcomer with at least as many confirmations may displace the weakest established one
    const strong = { ...base(), rule: { ...rule, regex: "strong" }, confirmations: 2 };
    expect(addCandidate(full, strong).map((c) => c.rule.regex)).toContain("strong");
    // thin candidates (one page) are still evictable
    const thin = [{ ...base(), rule: { ...rule, regex: "t1" } }, established("b", 3), established("c", 2)];
    expect(addCandidate(thin, spam).map((c) => c.rule.regex)).toContain("spam");
  });

  it("caps each key list at 10 without inflating once full", () => {
    let c = base();
    for (let i = 2; i <= 14; i++) c = recordConfirmation(c, keys(i, i), `t${i}`);
    expect(c.captureKeys).toHaveLength(MAX_KEYS);
    expect(c.orgKeys).toHaveLength(MAX_KEYS);
    const before = c.confirmations;
    c = recordConfirmation(c, keys(99, 99), "late");
    expect(c.confirmations).toBe(before);
  });

  it("evicts the worst (confirmations - misses), oldest first on a tie, when a 4th arrives", () => {
    const mk = (regex: string, conf: number, misses: number, seen: string): RepairCandidate => ({
      ...base(),
      rule: { ...rule, regex },
      confirmations: conf,
      misses,
      lastSeenAt: seen,
    });
    const list = [mk("a", 3, 0, "2028-01-03"), mk("b", 1, 0, "2028-01-02"), mk("c", 1, 0, "2028-01-01")];
    expect(addCandidate(list, mk("d", 2, 0, "2028-01-04")).map((c) => c.rule.regex)).toEqual(["a", "b", "d"]);
    expect(evict([mk("a", 3, 0, "x"), mk("b", 2, 2, "x"), mk("c", 2, 0, "x"), mk("d", 5, 0, "x")]).map((c) => c.rule.regex)).toEqual(["a", "c", "d"]);
  });

  it("canonicalises the capture path before hashing", () => {
    const base = canonicaliseCapturePath("https://www.acme.test/deal/1");
    expect(base).toBe("www.acme.test/deal/1");
    for (const variant of ["https://WWW.Acme.test/Deal/1/", "https://www.acme.test//deal///1//?x=1#frag", "http://www.acme.test/DEAL/1"]) {
      expect(canonicaliseCapturePath(variant)).toBe(base);
    }
    expect(canonicaliseCapturePath("https://www.acme.test/")).toBe("www.acme.test");
    expect(canonicaliseCapturePath("https://www.acme.test/deal/2")).not.toBe(base);
  });

  it("identifies rules by their matching parts only", () => {
    expect(ruleIdentity(rule)).toBe(ruleIdentity({ ...rule, strategy: "x" }));
    expect(ruleIdentity(rule)).not.toBe(ruleIdentity({ ...rule, regex: "B" }));
  });
});
