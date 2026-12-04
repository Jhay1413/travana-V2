import { describe, expect, it } from "vitest";
import type { SsMessage } from "../api/messages.api";
import { flattenMessagePages } from "./flatten-message-pages";

const msg = (id: string): SsMessage => ({
  id,
  conversation_id: "portal:x",
  direction: "inbound",
  message_type: "text",
  status: "delivered",
  created_at: "2026-03-10T10:00:00Z",
});

describe("flattenMessagePages", () => {
  it("joins the pages in order", () => {
    expect(flattenMessagePages([{ items: [msg("c"), msg("b")] }, { items: [msg("a")] }]).map((m) => m.id)).toEqual(["c", "b", "a"]);
  });
  it("drops a message that two overlapping pages both hold", () => {
    expect(flattenMessagePages([{ items: [msg("c"), msg("b")] }, { items: [msg("b"), msg("a")] }]).map((m) => m.id)).toEqual(["c", "b", "a"]);
  });
  it("is empty for no pages", () => {
    expect(flattenMessagePages([])).toEqual([]);
  });
});
