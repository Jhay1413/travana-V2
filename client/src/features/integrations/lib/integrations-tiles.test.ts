import { describe, expect, it } from "vitest";
import { buildTiles } from "./integrations-tiles";
import { ch, lostHealth, summaries } from "./integrations-test-data";

const byId = (tiles: ReturnType<typeof buildTiles>, id: string) => tiles.find((t) => t.id === id);

describe("buildTiles", () => {
  it("WhatsApp working, Instagram lost access, Messenger and Telegram not connected", () => {
    const s = summaries([ch({ id: "w" }), ch({ id: "i", channel_type: "instagram", name: "Tina IG" })], lostHealth("i", "instagram", "Tina IG"));
    const tiles = buildTiles(s, 12, false);
    expect(tiles.map((t) => t.id)).toEqual(["connected", "attention", "accounts", "auto-sent"]);
    expect(byId(tiles, "connected")).toMatchObject({ label: "Channels connected", value: "1 of 4", sub: "Facebook Messenger, Telegram not connected" });
    expect(byId(tiles, "attention")).toMatchObject({ label: "Needs attention", value: "1", sub: "Instagram", tone: "bad" });
    expect(byId(tiles, "accounts")).toMatchObject({ label: "Accounts connected", value: "1", sub: "Across every channel" });
    expect(byId(tiles, "auto-sent")).toMatchObject({ label: "Automatic messages this week", value: "12", sub: "Sent by Travana" });
  });

  it("says All connected and Everything is working when so", () => {
    const s = summaries([ch({ id: "w" }), ch({ id: "m", channel_type: "messenger" })], undefined, ["whatsapp", "messenger"]);
    const tiles = buildTiles(s, 0, false);
    expect(byId(tiles, "connected")).toMatchObject({ value: "2 of 2", sub: "All connected" });
    expect(byId(tiles, "attention")).toMatchObject({ value: "0", sub: "Everything is working", tone: "good" });
    expect(byId(tiles, "auto-sent")?.value).toBe("0");
  });

  it("counts every working account of a type, and a type with unfinished setup as needing attention", () => {
    const s = summaries([ch({ id: "a" }), ch({ id: "b" }), ch({ id: "c", channel_type: "telegram", activation_status: "AVAILABLE" })]);
    const tiles = buildTiles(s, undefined, false);
    expect(byId(tiles, "accounts")?.value).toBe("2");
    expect(byId(tiles, "attention")).toMatchObject({ value: "1", sub: "Telegram" });
    expect(byId(tiles, "auto-sent")?.value).toBe("—");
  });

  it("an inactive-only type is not counted as connected and not named as 'not connected'", () => {
    const s = summaries([ch({ id: "w" }), ch({ id: "m", channel_type: "messenger", is_active: false })], undefined, ["whatsapp", "messenger", "telegram"]);
    const tile = byId(buildTiles(s, 0, false), "connected");
    expect(tile).toMatchObject({ value: "1 of 3", sub: "Telegram not connected · Facebook Messenger inactive" });
    expect(byId(buildTiles(s, 0, false), "accounts")?.value).toBe("1");
  });

  it("shows dashes while loading, never made-up zeros", () => {
    const tiles = buildTiles([], undefined, true);
    expect(tiles.filter((t) => t.id !== "auto-sent").every((t) => t.value === "—")).toBe(true);
  });
});
