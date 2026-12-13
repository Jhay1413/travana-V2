import { describe, expect, it } from "vitest";
import type { ActivityEvent } from "@shared/integrations/integrations-activity.contract";
import { ACTIVITY_ROWS_SHOWN, activityRows, activityText, purposeNoun } from "./activity-row";
import { formatActivityTime, formatUkDay } from "./activity-time";

const ev = (over: Partial<ActivityEvent>): ActivityEvent => ({ id: "e", at: "2026-12-10T16:12:00Z", kind: "connected", channelType: "whatsapp", channelLabel: "WhatsApp", ...over });

describe("activityText and result", () => {
  it("builds each sentence", () => {
    expect(activityText(ev({ accountName: "Shop line" }))).toBe("connected: Shop line");
    expect(activityText(ev({ accountName: null }))).toBe("connected");
    expect(activityText(ev({ kind: "lost_access" }))).toBe("lost access");
    expect(activityText(ev({ kind: "lost_access", accountName: "Tina IG" }))).toBe("Tina IG lost access");
    expect(activityText(ev({ kind: "reconnect_started", actorName: "Ann Admin" }))).toBe("reconnect started by Ann Admin");
    expect(activityText(ev({ kind: "reconnect_started", actorName: null }))).toBe("reconnect started");
    expect(activityText(ev({ kind: "disconnected", accountName: "Tina IG", actorName: "Ann Admin" }))).toBe("Tina IG was disconnected by Ann Admin");
    expect(activityText(ev({ kind: "disconnected", accountName: null, actorName: null }))).toBe("an account was disconnected");
    expect(activityText(ev({ kind: "auto_sent", count: 4, purpose: "balance_reminder" }))).toBe("4 balance reminders sent");
    expect(activityText(ev({ kind: "auto_sent", count: 1, purpose: "balance_reminder" }))).toBe("1 balance reminder sent");
    expect(activityText(ev({ kind: "auto_not_sent", count: 4, purpose: "balance_reminder" }))).toBe("could not send 4 balance reminders");
  });

  it("maps the kind to the result pill", () => {
    const result = (kind: ActivityEvent["kind"]) => activityRows([ev({ kind })])[0].result;
    expect([result("connected"), result("disconnected"), result("auto_sent")]).toEqual(["ok", "ok", "ok"]);
    expect([result("lost_access"), result("auto_not_sent")]).toEqual(["failed", "failed"]);
    expect(result("reconnect_started")).toBe("check");
  });
});

describe("purposeNoun", () => {
  it("knows the built-in purposes and falls back for an unknown one", () => {
    expect(purposeNoun("out_of_hours", 2)).toBe("out-of-hours replies");
    expect(purposeNoun("some_new_thing", 1)).toBe("some new thing");
    expect(purposeNoun("some_new_thing", 3)).toBe("some new things");
    expect(purposeNoun(undefined, 2)).toBe("messages");
  });
});

describe("activityRows", () => {
  it("shows at most seven rows, in the order given, with the channel name", () => {
    const events = Array.from({ length: 12 }, (_, i) => ev({ id: `e${i}` }));
    const rows = activityRows(events);
    expect(rows).toHaveLength(ACTIVITY_ROWS_SHOWN);
    expect(rows[0]).toMatchObject({ id: "e0", name: "WhatsApp" });
    expect(activityRows(undefined)).toEqual([]);
  });
});

describe("times, in UK time", () => {
  const now = new Date("2026-12-10T20:00:00Z");
  it("today reads as a clock time, another day as a short date", () => {
    expect(formatActivityTime("2026-12-10T16:12:00Z", now)).toBe("16:12");
    expect(formatActivityTime("2026-12-09T16:12:00Z", now)).toBe("Wed 9 Dec");
  });
  it("uses London's clock in summer (BST) and the London date near midnight", () => {
    expect(formatActivityTime("2026-07-01T10:00:00Z", new Date("2026-07-01T12:00:00Z"))).toBe("11:00");
    // 23:30Z on 30 Jun is 00:30 on 1 Jul in London, so it is "today" on 1 Jul.
    expect(formatActivityTime("2026-06-30T23:30:00Z", new Date("2026-07-01T12:00:00Z"))).toBe("00:30");
  });
  it("gives an empty string for rubbish", () => {
    expect(formatActivityTime("nope", now)).toBe("");
    expect(formatUkDay("nope")).toBe("");
    expect(formatUkDay("2026-12-10T09:00:00Z")).toBe("Thu 10 Dec");
  });
});
