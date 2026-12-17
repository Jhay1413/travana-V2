import { describe, expect, it } from "vitest";
import type { AutoMessageItem } from "../types";
import {
  SEND_AS_KEYS,
  STAFF_DEFAULT_WORDING,
  STAFF_SENT_KEYS,
  STAFF_WHEN_TEXT,
  TEST_SEND_KEYS,
  isStaffSentKey,
  splitItems,
  hasTestSend,
  showsSendAs,
  channelCarrierKey,
  chipViews,
  daysProblem,
  draftFromItem,
  draftProblems,
  editorFields,
  formatSendAt,
  heldReason,
  smsBodyProblem,
  stateNote,
  switchView,
  testBlockedReason,
  thisMonthText,
  timingText,
  toUpdate,
  upcomingView,
} from "./auto-messages";

function item(patch: Partial<AutoMessageItem> = {}): AutoMessageItem {
  return {
    key: "departure_reminder",
    name: "Departure reminder",
    timing: { kind: "days_before", days: 14, anchor: "departure" },
    channel: "whatsapp",
    template: { name: "balance_due", channelId: "c1", language: "en", status: "approved" },
    smsBody: null,
    sendAs: "shop",
    on: false,
    alwaysOn: false,
    canSwitchOn: true,
    state: "off",
    stateReason: null,
    sentThisMonth: 0,
    ...patch,
  };
}

describe("timingText", () => {
  it("writes every timing in plain English", () => {
    expect(timingText({ kind: "event", text: "When a booking is created" })).toBe("When a booking is created");
    expect(timingText({ kind: "days_before", days: 14, anchor: "departure" })).toBe("14 days before departure");
    expect(timingText({ kind: "days_before", days: 1, anchor: "departure" })).toBe("1 day before departure");
    expect(timingText({ kind: "days_after", days: 3, anchor: "quote_sent" })).toBe("3 days after the quote is sent");
    expect(timingText({ kind: "days_after", days: 2, anchor: "return" })).toBe("2 days after they return home");
    expect(timingText({ kind: "on_date", anchor: "birthday" })).toBe("On the client's birthday");
  });
});

describe("stateNote", () => {
  it("shows green, grey, amber and red notes", () => {
    expect(stateNote(item({ on: true, state: "sending" }))).toEqual({ text: "On", tone: "green" });
    expect(stateNote(item({ on: true, alwaysOn: true, state: "sending" }))).toEqual({ text: "On request", tone: "green" });
    expect(stateNote(item())).toEqual({ text: "Off", tone: "grey" });
    expect(stateNote(item({ on: true, state: "paused", stateReason: "needs_reconnect" }))).toEqual({ text: "Paused: WhatsApp needs reconnecting", tone: "amber" });
    expect(stateNote(item({ on: true, state: "paused", stateReason: "scheduler_off" }))).toEqual({ text: "Paused: reminders are switched off on the server", tone: "amber" });
    expect(stateNote(item({ on: true, state: "blocked", stateReason: "template_not_approved" }))).toEqual({ text: "Template is not approved yet", tone: "red" });
  });
});

describe("switchView", () => {
  it("locks the sign-in link as always on", () => {
    expect(switchView(item({ alwaysOn: true, on: true }), "whatsapp")).toEqual({ kind: "locked" });
  });

  it("lets an item that is on always be switched off", () => {
    const v = switchView(item({ on: true, canSwitchOn: false, state: "blocked", stateReason: "template_missing" }), "whatsapp");
    expect(v).toEqual({ kind: "switch", checked: true, disabled: false, reason: "" });
  });

  it("disables an off item that cannot go on, with the reason worked out from what it shows", () => {
    const noTemplate = switchView(item({ canSwitchOn: false, template: null }), "whatsapp");
    expect(noTemplate).toMatchObject({ kind: "switch", disabled: true, reason: "Pick an approved template" });
    const waiting = switchView(item({ canSwitchOn: false, template: { name: "x", channelId: "c", language: "en", status: "pending" } }), "whatsapp");
    expect(waiting).toMatchObject({ disabled: true, reason: "Template is not approved yet" });
    const noText = switchView(item({ key: "out_of_hours", canSwitchOn: false, smsBody: null, template: null }), "whatsapp");
    expect(noText).toMatchObject({ disabled: true, reason: "Write the message first" });
  });

  it("uses the server's reason first, even when the local inference would say something else", () => {
    const v = switchView(item({ canSwitchOn: false, stateReason: "mapping_mismatch" }), "whatsapp");
    expect(v).toMatchObject({ kind: "switch", disabled: true, reason: "The template's details don't match. Set them in WhatsApp templates" });
    const text = switchView(item({ canSwitchOn: false, stateReason: "sms_not_configured", smsBody: "Hi" }), "sms");
    expect(text).toMatchObject({ disabled: true, reason: "Text messaging is not set up" });
  });

  it("says not available yet when nothing explains why it cannot go on", () => {
    const v = switchView(item({ canSwitchOn: false }), "whatsapp");
    expect(v).toEqual({ kind: "unavailable", text: "Not available yet" });
  });

  it("an enabled off item is a plain switch", () => {
    expect(switchView(item(), "whatsapp")).toEqual({ kind: "switch", checked: false, disabled: false, reason: "" });
    expect(heldReason(item(), "whatsapp")).toBeNull();
  });
});

describe("send as and test send keys", () => {
  it("shows Send as only where the server reads it", () => {
    expect(SEND_AS_KEYS).toEqual(["quote_follow_up", "welcome_home"]);
    for (const key of ["booking_confirmation", "portal_ready", "departure_reminder", "portal_sign_in", "birthday", "out_of_hours"] as const) {
      expect(showsSendAs(key)).toBe(false);
    }
    expect(showsSendAs("welcome_home")).toBe(true);
  });

  it("shows the test button only for messages the server can test", () => {
    expect(TEST_SEND_KEYS).toEqual(["booking_confirmation", "portal_ready", "departure_reminder"]);
    for (const key of ["portal_sign_in", "quote_follow_up", "welcome_home", "birthday", "out_of_hours"] as const) {
      expect(hasTestSend(key)).toBe(false);
    }
    expect(hasTestSend("departure_reminder")).toBe(true);
  });
});

describe("thisMonthText", () => {
  it("shows the count or a dash", () => {
    expect(thisMonthText(0)).toBe("—");
    expect(thisMonthText(46)).toBe("46 sent");
  });
});

describe("daysProblem", () => {
  it("accepts whole numbers in range only", () => {
    expect(daysProblem("departure_reminder", "14")).toBeNull();
    expect(daysProblem("departure_reminder", "366")).toBe("Enter a number of days from 0 to 365");
    expect(daysProblem("quote_follow_up", "0")).toBe("Enter a number of days from 1 to 30");
    expect(daysProblem("welcome_home", "0")).toBeNull();
    expect(daysProblem("departure_reminder", "2.5")).not.toBeNull();
    expect(daysProblem("departure_reminder", "")).not.toBeNull();
  });
});

describe("editorFields", () => {
  it("shows days only for timed messages", () => {
    expect(editorFields(item(), "whatsapp").days).toBe(true);
    expect(editorFields(item({ timing: { kind: "event", text: "x" } }), "whatsapp").days).toBe(false);
    expect(editorFields(item({ timing: { kind: "on_date", anchor: "birthday" } }), "whatsapp").days).toBe(false);
  });

  it("shows chips for WhatsApp and the text box for the text channel", () => {
    expect(editorFields(item(), "whatsapp")).toMatchObject({ chips: true, textarea: false });
    expect(editorFields(item(), "sms")).toMatchObject({ chips: false, textarea: true });
  });

  it("out of hours is always text, never chips", () => {
    expect(editorFields(item({ key: "out_of_hours" }), "whatsapp")).toMatchObject({ chips: false, textarea: true });
  });

  it("the sign-in link never has a text box", () => {
    expect(editorFields(item({ key: "portal_sign_in" }), "sms").textarea).toBe(false);
  });
});

describe("smsBodyProblem", () => {
  it("needs 1 to 480 plain characters", () => {
    expect(smsBodyProblem("")).toBe("Write the message first");
    expect(smsBodyProblem("Hello {{first_name}}")).toBeNull();
    expect(smsBodyProblem("a".repeat(481))).toContain("480");
    expect(smsBodyProblem("Hi \u{1F600}")).toContain("plain characters");
  });
});

describe("toUpdate", () => {
  it("sends only what changed", () => {
    const it1 = item();
    const fields = editorFields(it1, "whatsapp");
    expect(toUpdate(it1, draftFromItem(it1), fields)).toBeNull();
    const draft = { ...draftFromItem(it1), days: "7", sendAs: "agent" as const, template: { name: "other", channelId: "c1", language: "en" } };
    expect(toUpdate(it1, draft, fields)).toEqual({ days: 7, sendAs: "agent", template: { name: "other", channelId: "c1", language: "en" } });
  });

  it("sends the text when it changed on the text channel", () => {
    const it1 = item({ smsBody: "Old" });
    const fields = editorFields(it1, "sms");
    expect(toUpdate(it1, { ...draftFromItem(it1), smsBody: " New " }, fields)).toEqual({ smsBody: "New" });
  });

  it("ignores hidden fields", () => {
    const it1 = item({ timing: { kind: "event", text: "x" } });
    const fields = editorFields(it1, "whatsapp");
    expect(toUpdate(it1, { ...draftFromItem(it1), days: "99" }, fields)).toBeNull();
  });
});

describe("draftProblems and testBlockedReason", () => {
  it("reports days and message problems, and blocks the test while dirty or invalid", () => {
    const it1 = item();
    const fields = editorFields(it1, "sms");
    const problems = draftProblems(it1, { ...draftFromItem(it1), days: "x" }, fields);
    expect(problems.days).not.toBeNull();
    expect(problems.message).toBe("Write the message first");
    expect(testBlockedReason(false, problems)).toContain("Fix");
    const ok = { days: null, message: null };
    expect(testBlockedReason(true, ok)).toContain("Save");
    expect(testBlockedReason(false, ok)).toBeNull();
  });
});

describe("chipViews", () => {
  const sources = [
    { name: "balance_due", language: "en", status: "approved" as const, hasDetails: true },
    { name: "waiting_one", language: "en", status: "pending" as const, hasDetails: true },
    { name: "legacy", language: "en", status: "approved" as const, hasDetails: false },
  ];

  it("only approved templates with details are selectable; others dim with a status", () => {
    const chips = chipViews(sources, null, "c1");
    expect(chips[0]).toMatchObject({ label: "balance_due", disabled: false, selected: false });
    expect(chips[1]).toMatchObject({ label: "waiting_one (waiting for Meta)", disabled: true });
    expect(chips[2]).toMatchObject({ disabled: true });
  });

  it("marks the saved template selected, even a legacy one", () => {
    const chips = chipViews(sources, { name: "legacy", channelId: "c1", language: "en" }, "c1");
    expect(chips[2]).toMatchObject({ selected: true, disabled: false });
  });

  it("does not select a template of another number", () => {
    const chips = chipViews(sources, { name: "balance_due", channelId: "other", language: "en" }, "c1");
    expect(chips[0]?.selected).toBe(false);
  });
});

describe("coming up", () => {
  it("formats the send time in UK time", () => {
    expect(formatSendAt("2026-12-15T09:00:00.000Z")).toBe("Tue 15 Dec at 09:00");
    expect(formatSendAt("2026-07-15T08:00:00.000Z")).toBe("Wed 15 Jul at 09:00");
    expect(formatSendAt("nonsense")).toBe("");
  });

  it("covers events, nothing due and up to three rows", () => {
    expect(upcomingView({ kind: "event" })).toEqual({ kind: "event", text: "Sends when it happens" });
    expect(upcomingView({ kind: "scheduled", items: [] })).toEqual({ kind: "empty", text: "Nothing due in the next 7 days" });
    const view = upcomingView({
      kind: "scheduled",
      items: [
        { who: "Sarah Henderson", destination: "Lanzarote", sendAt: "2026-12-15T09:00:00.000Z" },
        { who: "Karen Lowe", destination: null, sendAt: "2026-12-16T09:00:00.000Z" },
        { who: "A", destination: "B", sendAt: "2026-12-17T09:00:00.000Z" },
        { who: "D", destination: "E", sendAt: "2026-12-18T09:00:00.000Z" },
      ],
    });
    expect(view.kind).toBe("rows");
    if (view.kind === "rows") {
      expect(view.rows).toHaveLength(3);
      expect(view.rows[0]).toEqual({ who: "Sarah Henderson, Lanzarote", when: "Tue 15 Dec at 09:00" });
      expect(view.rows[1]?.who).toBe("Karen Lowe");
    }
  });
});

describe("channelCarrierKey", () => {
  it("picks the first message the server can update", () => {
    const unavailable = item({ key: "birthday", canSwitchOn: false });
    expect(channelCarrierKey([unavailable, item()], "whatsapp")).toBe("departure_reminder");
    expect(channelCarrierKey([unavailable], "whatsapp")).toBeNull();
  });
});

describe("staff-sent balance reminders", () => {
  // The server's key union may not list these yet, so the items are built through a cast of the key.
  const staff = (key: string): AutoMessageItem => item({ key: key as AutoMessageItem["key"], name: key });

  it("knows the four keys and nothing else", () => {
    expect(STAFF_SENT_KEYS).toEqual(["balance_chase_1", "balance_chase_2", "balance_chase_final", "balance_new_date"]);
    expect(isStaffSentKey("balance_chase_final")).toBe(true);
    expect(isStaffSentKey("departure_reminder")).toBe(false);
  });

  it("splits them from the automatic messages, in the fixed order", () => {
    const items = [staff("balance_new_date"), item(), staff("balance_chase_1")];
    const { automatic, staffSent } = splitItems(items);
    expect(automatic.map((i) => i.key)).toEqual(["departure_reminder"]);
    expect(staffSent.map((i) => i.key)).toEqual(["balance_chase_1", "balance_new_date"]);
  });

  it("edits both the template and the text, with no days field and no test send", () => {
    const s = staff("balance_chase_2");
    expect(editorFields(s, "sms")).toEqual({ days: false, chips: true, textarea: true });
    expect(editorFields(s, "whatsapp")).toEqual({ days: false, chips: true, textarea: true });
    expect(hasTestSend(s.key)).toBe(false);
  });

  it("allows a blank text (the built-in wording is used) but still checks what is written", () => {
    const s = staff("balance_chase_1");
    const fields = editorFields(s, "whatsapp");
    const blank = { ...draftFromItem(s), smsBody: "" };
    expect(draftProblems(s, blank, fields).message).toBeNull();
    expect(draftProblems(s, { ...blank, smsBody: "café \u{1F600}" }, fields).message).not.toBeNull();
    // An ordinary message still needs its text.
    const plain = item();
    expect(draftProblems(plain, { ...draftFromItem(plain), smsBody: "" }, { days: false, chips: false, textarea: true }).message).toBe("Write the message first");
  });

  it("has built-in wording and a timing line for each key", () => {
    for (const key of STAFF_SENT_KEYS) {
      expect(STAFF_DEFAULT_WORDING[key]).toContain("{Amount still to pay}");
      expect(STAFF_WHEN_TEXT[key]).toBeTruthy();
    }
  });
});
