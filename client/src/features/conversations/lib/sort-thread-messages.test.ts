import { describe, expect, it } from "vitest";
import type { ConversationMessage } from "../types";
import { sortThreadMessages } from "./sort-thread-messages";

const m = (id: string, sentAt: string): ConversationMessage => ({ id, direction: "inbound", body: id, sentAt });
const T = "2026-03-10T10:00:00Z";

describe("sortThreadMessages", () => {
  it("orders by time", () => {
    expect(sortThreadMessages([m("b", "2026-03-10T10:00:02Z"), m("a", "2026-03-10T10:00:01Z")]).map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("breaks equal timestamps by id when asked, whatever order they arrive in", () => {
    expect(sortThreadMessages([m("c", T), m("a", T), m("b", T)], { tieBreakById: true }).map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(sortThreadMessages([m("b", T), m("c", T), m("a", T)], { tieBreakById: true }).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
  it("leaves equal timestamps in the given order otherwise (SendSeven threads)", () => {
    expect(sortThreadMessages([m("c", T), m("a", T), m("b", T)]).map((x) => x.id)).toEqual(["c", "a", "b"]);
  });
  it("does not change the input", () => {
    const input = [m("b", T), m("a", T)];
    sortThreadMessages(input, { tieBreakById: true });
    expect(input.map((x) => x.id)).toEqual(["b", "a"]);
  });
});
