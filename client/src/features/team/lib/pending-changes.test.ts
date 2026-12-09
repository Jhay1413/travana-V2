import { describe, expect, it, vi } from "vitest";
import {
  buildPlan,
  describeStep,
  effectiveState,
  normaliseShare,
  runPlan,
  violatesShopRule,
  shareChanged,
  type PanelState,
  type SaveStep,
} from "./pending-changes";

const baseline: PanelState = { role: "agent", shopIds: ["h"], share: "" };
const all = { role: true, shops: true, share: true };
const name = (id: string) => ({ h: "Houghton", d: "Durham" })[id] ?? id;

describe("effectiveState", () => {
  it("lays the draft over the baseline", () => {
    expect(effectiveState(baseline, {})).toEqual(baseline);
    expect(effectiveState(baseline, { role: "branch_manager" })).toEqual({ ...baseline, role: "branch_manager" });
  });
});

describe("shares", () => {
  it("normalises server decimals", () => {
    expect(normaliseShare("60.00")).toBe("60");
    expect(normaliseShare("62.50")).toBe("62.5");
    expect(normaliseShare(null)).toBe("");
  });
  it("compares numerically", () => {
    expect(shareChanged("60", "60.0")).toBe(false);
    expect(shareChanged("60", " 60 ")).toBe(false);
    expect(shareChanged("60", "61")).toBe(true);
    expect(shareChanged("", "0")).toBe(true);
    expect(shareChanged("60", "")).toBe(true);
  });
});

describe("buildPlan", () => {
  it("is empty when nothing changed (no-op)", () => {
    expect(buildPlan(baseline, baseline, all, name)).toEqual([]);
    expect(buildPlan(baseline, { ...baseline, shopIds: [...baseline.shopIds] }, all, name)).toEqual([]);
  });

  it("orders role, shop adds, shop removes, then share", () => {
    const hw = { role: "agent", shopIds: ["h"], share: "50" };
    const steps = buildPlan(hw, { role: "branch_manager", shopIds: ["d"], share: "60" }, all, name);
    expect(steps).toEqual([
      { kind: "role", role: "branch_manager" },
      { kind: "shop-add", branchId: "d", name: "Durham" },
      { kind: "shop-remove", branchId: "h", name: "Houghton" },
      { kind: "share", value: "60" },
    ]);
  });

  it("adds shops before removing so nobody is left with none part-way", () => {
    const steps = buildPlan({ ...baseline, shopIds: ["h"] }, { ...baseline, shopIds: ["d"] }, all, name);
    expect(steps.map((s) => s.kind)).toEqual(["shop-add", "shop-remove"]);
  });

  it("ignores edits the viewer may not make", () => {
    const eff = { role: "branch_manager", shopIds: ["d"], share: "70" };
    expect(buildPlan(baseline, eff, { role: false, shops: false, share: false }, name)).toEqual([]);
    expect(buildPlan(baseline, eff, { role: true, shops: false, share: false }, name)).toEqual([{ kind: "role", role: "branch_manager" }]);
  });

  it("treats shop order as irrelevant", () => {
    const base = { ...baseline, shopIds: ["h", "d"] };
    expect(buildPlan(base, { ...base, shopIds: ["d", "h"] }, all, name)).toEqual([]);
  });
});

describe("last-shop rule", () => {
  const owner: PanelState = { role: "org_admin", shopIds: ["h"], share: "" };
  it("refuses a plan that ends with a non-owner and no shops", () => {
    // Owner, untick the only shop, then back to Agent: effective is Agent with no shops.
    expect(buildPlan(owner, { role: "agent", shopIds: [], share: "" }, all, name)).toEqual([]);
    expect(buildPlan(baseline, { ...baseline, shopIds: [] }, all, name)).toEqual([]);
  });
  it("allows an owner to have no shops", () => {
    expect(buildPlan(owner, { ...owner, shopIds: [] }, all, name)).toEqual([{ kind: "shop-remove", branchId: "h", name: "Houghton" }]);
  });
  it("allows the same draft once a shop is added back", () => {
    const steps = buildPlan(owner, { role: "agent", shopIds: ["d"], share: "" }, all, name);
    expect(steps.map((s) => s.kind)).toEqual(["role", "shop-add", "shop-remove"]);
  });
  it("does not apply where shops cannot be edited (homeworkers)", () => {
    const hw: PanelState = { role: "homeworker", shopIds: [], share: "50" };
    expect(buildPlan(hw, { ...hw, share: "60" }, { role: false, shops: false, share: true }, name)).toEqual([{ kind: "share", value: "60" }]);
    expect(violatesShopRule({ ...hw }, { role: false, shops: false, share: true })).toBe(false);
  });
});

describe("describeStep", () => {
  it("names the step in plain words", () => {
    expect(describeStep({ kind: "role", role: "branch_manager" })).toBe("changing the role to Manager");
    expect(describeStep({ kind: "shop-add", branchId: "d", name: "Durham" })).toBe("adding them to Durham");
    expect(describeStep({ kind: "shop-remove", branchId: "h", name: "Houghton" })).toBe("removing them from Houghton");
    expect(describeStep({ kind: "share", value: "60" })).toBe("saving the commission share");
  });
});

describe("runPlan", () => {
  const steps: SaveStep[] = [
    { kind: "role", role: "agent" },
    { kind: "shop-add", branchId: "d", name: "Durham" },
    { kind: "share", value: "60" },
  ];

  it("runs an empty plan without calling anything", async () => {
    const exec = vi.fn();
    expect(await runPlan([], exec)).toEqual({ completed: [], failed: null, remaining: [] });
    expect(exec).not.toHaveBeenCalled();
  });

  it("runs every step in order", async () => {
    const order: string[] = [];
    const result = await runPlan(steps, async (s) => {
      order.push(s.kind);
    });
    expect(order).toEqual(["role", "shop-add", "share"]);
    expect(result.completed).toHaveLength(3);
    expect(result.failed).toBeNull();
  });

  it("stops at the first failure and reports what is left", async () => {
    const boom = new Error("All 25 seats are in use");
    const exec = vi.fn(async (s: SaveStep) => {
      if (s.kind === "shop-add") throw boom;
    });
    const result = await runPlan(steps, exec);
    expect(exec).toHaveBeenCalledTimes(2);
    expect(result.completed).toEqual([steps[0]]);
    expect(result.failed).toEqual({ step: steps[1], error: boom });
    expect(result.remaining).toEqual([steps[2]]);
  });
});
