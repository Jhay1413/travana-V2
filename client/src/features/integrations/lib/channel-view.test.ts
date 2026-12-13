import { describe, expect, it } from "vitest";
import { groupChannelsByType } from "./channel-groups";
import { PILLS, accountName, accountSubtitle, cardMeta, cardPill, summariseTypes } from "./channel-view";
import { ch, lostHealth, summaries } from "./integrations-test-data";

describe("summariseTypes", () => {
  it("one summary per page type, in order, 'off' with no account", () => {
    const s = summaries([]);
    expect(s.map((x) => [x.type, x.state, x.working])).toEqual([["whatsapp", "off", 0], ["messenger", "off", 0], ["instagram", "off", 0], ["telegram", "off", 0]]);
  });

  it("leaves out types the page does not offer, even when the agency has such a channel", () => {
    const groups = groupChannelsByType(["whatsapp"], [ch({ id: "e", channel_type: "email" }), ch({ id: "w" })]);
    expect(summariseTypes(groups, null).map((x) => x.type)).toEqual(["whatsapp"]);
  });

  it("is on with a working account", () => {
    expect(summaries([ch({})])[0]).toMatchObject({ state: "on", working: 1, broken: [] });
  });

  it("is error when any account lost access, with the others still counted as working", () => {
    const s = summaries([ch({ id: "a" }), ch({ id: "b", name: "Second" })], lostHealth("b", "whatsapp", "Second"))[0];
    expect(s.state).toBe("error");
    expect(s.working).toBe(1);
    expect(s.broken.map((a) => a.channel.id)).toEqual(["b"]);
    expect(s.broken[0].lostAt).toBe("2026-12-10T09:00:00Z");
  });

  it("is warn for setup that was never finished, and error beats warn", () => {
    expect(summaries([ch({ activation_status: "AVAILABLE" })])[0].state).toBe("warn");
    expect(summaries([ch({ id: "a", activation_status: "AVAILABLE" }), ch({ id: "b" })], lostHealth("b", "whatsapp", "Shop line"))[0].state).toBe("error");
  });

  it("reads an inactive-only type as Inactive (not off, not connected), and keeps its account", () => {
    const s = summaries([ch({ is_active: false })])[0];
    expect(s.state).toBe("inactive");
    expect(s.working).toBe(0);
    expect(s.accounts).toHaveLength(1);
    expect(s.accounts[0].pill).toBe("inactive");
    expect(PILLS.inactive).toMatchObject({ label: "Inactive", bg: "#F1F4F8", fg: "#4B5563" });
    expect(cardPill(s, null)).toBe("inactive");
  });

  it("a working account beats an inactive one", () => {
    expect(summaries([ch({ id: "a", is_active: false }), ch({ id: "b" })])[0]).toMatchObject({ state: "on", working: 1 });
  });

  it("carries connectable into the summary", () => {
    expect(summaries([])[0].connectable).toBe(true);
  });

  it("drops a type that is not offered and has no account, but keeps one that has accounts (not connectable)", () => {
    const none = groupChannelsByType(["whatsapp", "messenger", "instagram"], []);
    expect(summariseTypes(none, null).map((x) => x.type)).toEqual(["whatsapp", "messenger", "instagram"]);
    const kept = summariseTypes(groupChannelsByType(["whatsapp"], [ch({ id: "t", channel_type: "telegram", name: "Bot" })]), null);
    expect(kept.map((x) => [x.type, x.connectable, x.accounts.length])).toEqual([["whatsapp", true, 0], ["telegram", false, 1]]);
  });
});

describe("cardPill", () => {
  it("is Connecting while that type's link is being made", () => {
    const s = summaries([ch({})])[0];
    expect(cardPill(s, "whatsapp")).toBe("busy");
    expect(cardPill(s, "instagram")).toBe("on");
    expect(cardPill(s, null)).toBe("on");
  });
});

describe("cardMeta", () => {
  it("is empty with no account, the number for one, a count for several", () => {
    expect(cardMeta(summaries([])[0])).toBe("");
    expect(cardMeta(summaries([ch({ phone_number_formatted: "+44 7700 900123" })])[0])).toBe("+44 7700 900123");
    expect(cardMeta(summaries([ch({ identifier: "@tina" })])[0])).toBe("@tina");
    expect(cardMeta(summaries([ch({})])[0])).toBe("1 account");
    expect(cardMeta(summaries([ch({ id: "a" }), ch({ id: "b" })])[0])).toBe("2 accounts");
  });
});

describe("account text", () => {
  it("name falls back to the channel's name, subtitle to the type", () => {
    expect(accountName(ch({ name: null }))).toBe("WhatsApp");
    expect(accountName(ch({ name: "Shop line" }))).toBe("Shop line");
    expect(accountSubtitle(ch({ phone_number_formatted: "+44 1", is_coexistence: true }))).toBe("+44 1 · coexistence");
    expect(accountSubtitle(ch({}))).toBe("whatsapp");
  });
});
