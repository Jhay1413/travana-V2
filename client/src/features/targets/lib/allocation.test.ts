import { businessDrift, driftMessage, profitSoFar, shopDrift, unbalancedMonths, agentKey, liveMonth, isBusinessSet } from "./allocation";
import { evenMonths, sum } from "./months";
import { makeAgent, makeBranch, makeYear } from "./targets-fixtures";

describe("drift", () => {
  it("is zero when shops plus homeworkers equal the business target", () => {
    expect(businessDrift(makeYear())).toBe(0);
  });

  it("is negative when money is not allocated yet and positive when it is over", () => {
    const short = makeYear({ branches: [makeBranch({ id: "hetton", name: "Hetton" }, 50000), makeBranch({ id: "durham", name: "Durham" }, 30000)] });
    expect(businessDrift(short)).toBe(-10000);
    const over = makeYear({ branches: [makeBranch({ id: "hetton", name: "Hetton" }, 70000), makeBranch({ id: "durham", name: "Durham" }, 30000)] });
    expect(businessDrift(over)).toBe(10000);
  });

  it("works out the drift of a shop from its agents", () => {
    expect(shopDrift(makeYear(), "hetton")).toBe(0);
    const data = makeYear({ agents: [makeAgent({ userId: "sarah", branchId: "hetton" }, 45000)] });
    expect(shopDrift(data, "hetton")).toBe(-15000);
  });

  it("words it for people", () => {
    expect(driftMessage(0)).toEqual({ tone: "ok", text: "Fully allocated" });
    expect(driftMessage(-2000).text).toBe("£2,000 not allocated yet");
    expect(driftMessage(2000).text).toBe("£2,000 over");
    expect(driftMessage(2000).tone).toBe("bad");
  });

  it("finds months where the levels do not add up", () => {
    expect(unbalancedMonths(makeYear())).toEqual([]);
    const biz = evenMonths(100000);
    biz[3] += 100;
    expect(unbalancedMonths(makeYear({ business: { months: biz, actual: [] } }))).toEqual([3]);
  });

  it("adds profit up to the current month only", () => {
    expect(profitSoFar([1, 2, 3, 4, 5], 3)).toBe(6);
    expect(profitSoFar([1, 2, 3], 12)).toBe(6);
    expect(profitSoFar([1, 2, 3], 0)).toBe(0);
  });
});

describe('agent keys', () => {
  it('keeps the same person in two shops apart', () => {
    const data = makeYear({ agents: [makeAgent({ userId: 'x', branchId: 'hetton' }, 1000), makeAgent({ userId: 'x', branchId: 'durham' }, 2000)] });
    expect(agentKey(data.agents[0])).toBe('hetton|x');
    expect(agentKey(data.agents[1])).toBe('durham|x');
    expect(agentKey(data.agents[0])).not.toBe(agentKey(data.agents[1]));
  });
});

describe('business set and live month', () => {
  it('treats zero months as not set', () => {
    expect(isBusinessSet(makeYear())).toBe(true);
    expect(isBusinessSet(makeYear({ business: { months: Array(12).fill(0), actual: [] } }))).toBe(false);
    expect(isBusinessSet(makeYear({ business: null }))).toBe(false);
  });

  it('only has a month to date while the year is under way', () => {
    expect(liveMonth({ elapsed: 0.5, currentMonth: 6 })).toBe(6);
    expect(liveMonth({ elapsed: 1, currentMonth: 12 })).toBe(0);
    expect(liveMonth({ elapsed: 0, currentMonth: 0 })).toBe(0);
  });
});
