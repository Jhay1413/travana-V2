import { describe, expect, it } from "vitest";
import { liveDetailRow } from "./trip-detail";
import { tripRow } from "./trip-test-data";

describe("liveDetailRow", () => {
  const snapshot = tripRow({ agentId: "u1", agentName: "James Love" });

  it("is null when nothing is open", () => {
    expect(liveDetailRow(null, [[snapshot]])).toBeNull();
  });

  it("reads the live row, so a reassign shows the new agent", () => {
    const live = tripRow({ agentId: "u2", agentName: "Ann Agent" });
    expect(liveDetailRow(snapshot, [undefined, [tripRow({ id: "booking:other" }), live]])?.agentName).toBe("Ann Agent");
  });

  it("falls back to the snapshot when the row is no longer in any list", () => {
    expect(liveDetailRow(snapshot, [[tripRow({ id: "booking:other" })], undefined])).toBe(snapshot);
    expect(liveDetailRow(snapshot, [])).toBe(snapshot);
  });
});
