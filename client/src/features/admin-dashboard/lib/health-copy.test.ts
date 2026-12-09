import { describe, expect, it } from "vitest";
import { rateBarPct, viewsSub } from "./health-copy";

// Still used by the agent profile health tiles (features/agent-profile/lib/health-copy.ts).
describe("health-copy", () => {
  it("shows views per quote to one decimal", () => {
    expect(viewsSub(7, 3)).toBe("From 3 quotes sent, so 2.3 views per quote");
    expect(viewsSub(5, 0)).toBe("From 0 quotes sent, so 0 views per quote");
    expect(viewsSub(0, 0)).toBe("From 0 quotes sent, so 0 views per quote");
    expect(viewsSub(6, 1)).toBe("From 1 quote sent, so 6.0 views per quote");
  });

  it("scales the commission rate bar to the benchmark", () => {
    expect(rateBarPct(6.25)).toBe(50);
    expect(rateBarPct(30)).toBe(100);
    expect(rateBarPct(-1)).toBe(0);
  });
});
