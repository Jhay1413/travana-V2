import { describe, expect, it } from "vitest";
import type { AutoMessageItem, AutoMessagesView } from "@/features/message-centre";
import { testCandidates } from "./test-send";
import { BY_TEXT_LINE, whatItDoes } from "./what-it-does";

const item = (key: AutoMessageItem["key"], over: Partial<AutoMessageItem> = {}): AutoMessageItem => ({
  key,
  name: key,
  timing: { kind: "event", text: "x" },
  channel: "whatsapp",
  template: { name: "t", channelId: "c", language: "en", status: "approved" },
  smsBody: null,
  sendAs: "shop",
  on: false,
  alwaysOn: false,
  canSwitchOn: true,
  state: "off",
  stateReason: null,
  sentThisMonth: 0,
  ...over,
});
const view = (items: AutoMessageItem[], channel: "whatsapp" | "sms" = "whatsapp"): AutoMessagesView => ({
  channel,
  schedulerEnabled: true,
  quietHours: { on: false, from: "21:00", to: "08:00" },
  items,
});

describe("testCandidates", () => {
  it("lists the testable messages that are on or can be switched on and have an approved template", () => {
    const v = view([
      item("booking_confirmation"),
      item("portal_ready", { on: true, canSwitchOn: false, state: "sending" }),
      item("balance_reminder", { template: null, canSwitchOn: false }),
      item("departure_reminder", { template: { name: "t", channelId: "c", language: "en", status: "pending" } }),
      item("portal_sign_in"),
      item("birthday"),
    ]);
    expect(testCandidates(v).map((i) => i.key)).toEqual(["booking_confirmation", "portal_ready"]);
  });

  it("is empty when the agency sends by text message, or nothing has loaded", () => {
    expect(testCandidates(view([item("booking_confirmation")], "sms"))).toEqual([]);
    expect(testCandidates(undefined)).toEqual([]);
  });
});

describe("whatItDoes", () => {
  it("a channel other than WhatsApp is a plain list", () => {
    expect(whatItDoes("messenger", undefined)).toEqual([{ key: "Two-way chats", label: "Two-way chats" }, { key: "Messages from your Facebook page", label: "Messages from your Facebook page" }]);
    expect(whatItDoes("instagram", undefined).every((r) => r.note === undefined)).toBe(true);
  });

  it("WhatsApp shows each automatic message with its real state, between the plain lines", () => {
    const rows = whatItDoes("whatsapp", view([item("booking_confirmation", { on: true, state: "sending" }), item("balance_reminder", { state: "paused", stateReason: "scheduler_off", on: true }), item("out_of_hours")]));
    expect(rows.map((r) => r.label)).toEqual(["Two-way chats", "booking_confirmation", "balance_reminder", "out_of_hours", "Send quote links"]);
    expect(rows[1].note).toMatchObject({ text: "On", tone: "green" });
    expect(rows[2].note?.tone).toBe("amber");
    expect(rows.find((r) => r.label === "out_of_hours")?.note).toMatchObject({ text: "Off", tone: "grey" });
  });

  it("WhatsApp shows just the plain lines until the messages load, and says so when they go by text", () => {
    expect(whatItDoes("whatsapp", undefined).map((r) => r.label)).toEqual(["Two-way chats", "Send quote links"]);
    expect(whatItDoes("whatsapp", view([item("booking_confirmation")], "sms")).map((r) => r.label)).toContain(BY_TEXT_LINE);
  });

  it("lists every automatic message with its own state, the out-of-hours reply included (it does go by WhatsApp)", () => {
    const keys: AutoMessageItem["key"][] = ["booking_confirmation", "portal_ready", "balance_reminder", "departure_reminder", "portal_sign_in", "quote_follow_up", "welcome_home", "birthday", "out_of_hours"];
    const rows = whatItDoes("whatsapp", view(keys.map((k) => item(k))));
    expect(rows.map((r) => r.label)).toEqual(["Two-way chats", ...keys, "Send quote links"]);
    expect(rows.filter((r) => keys.includes(r.label as AutoMessageItem["key"])).every((r) => r.note !== undefined)).toBe(true);
  });
});
