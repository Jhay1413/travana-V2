import { describe, expect, it } from "vitest";
import { invalidationPlanFor } from "./conversation-invalidation";

const P = "portal:0b7c9e66-7425-40de-944b-e07fc1f90ae7";
const S = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

describe("invalidationPlanFor (which data a realtime event or mutation refreshes)", () => {
  it("a portal event refreshes the portal list, counts and thread, and not SendSeven's", () => {
    expect(invalidationPlanFor([P])).toEqual({ sendSeven: false, portal: true, threadIds: [P] });
  });

  it("a SendSeven event refreshes only SendSeven's data, never the portal list or counts", () => {
    expect(invalidationPlanFor([S])).toEqual({ sendSeven: true, portal: false, threadIds: [S] });
  });

  it("a burst holding both kinds refreshes both, each thread once", () => {
    expect(invalidationPlanFor([S, P, S])).toEqual({ sendSeven: true, portal: true, threadIds: [S, P] });
  });

  it("a resync or reconnect (no ids) refreshes both", () => {
    expect(invalidationPlanFor([])).toEqual({ sendSeven: true, portal: true, threadIds: [] });
  });
});
