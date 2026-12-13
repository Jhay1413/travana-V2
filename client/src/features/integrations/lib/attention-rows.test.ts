import { describe, expect, it } from "vitest";
import { attentionRows } from "./attention-rows";
import { ch, lostHealth, summaries } from "./integrations-test-data";

describe("attentionRows", () => {
  it("is empty when everything works", () => {
    expect(attentionRows(summaries([ch({})]))).toEqual([]);
  });

  it("one row per broken account: lost access with the date, or setup not finished", () => {
    const s = summaries(
      [ch({ id: "w1" }), ch({ id: "w2", name: "Second line" }), ch({ id: "i1", channel_type: "instagram", name: "Tina IG", activation_status: "AVAILABLE" })],
      lostHealth("w2", "whatsapp", "Second line", "2026-12-10T09:00:00Z"),
    );
    expect(attentionRows(s)).toEqual([
      { channelId: "w2", type: "whatsapp", connectable: true, channelLabel: "WhatsApp", accountName: "Second line", problem: "Lost access on Thu 10 Dec", fixLabel: "Reconnect" },
      { channelId: "i1", type: "instagram", connectable: true, channelLabel: "Instagram", accountName: "Tina IG", problem: "Setup isn't finished", fixLabel: "Finish setup" },
    ]);
  });

  it("marks a row of a type the agency can no longer connect as not connectable", () => {
    const s = summaries([ch({ id: "t", channel_type: "telegram", name: "Bot", activation_status: "AVAILABLE" })], undefined, ["whatsapp"]);
    expect(attentionRows(s).map((r) => [r.channelId, r.connectable])).toEqual([["t", false]]);
  });

  it("says just Lost access when the health report has no time", () => {
    const s = summaries([ch({ id: "w" })], lostHealth("w", "whatsapp", "Shop line", null));
    expect(attentionRows(s)[0].problem).toBe("Lost access");
  });
});
