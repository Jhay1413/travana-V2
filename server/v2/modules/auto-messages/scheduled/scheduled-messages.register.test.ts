import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./scheduled-messages.service", () => ({ upcomingFor: vi.fn(async () => []) }));
vi.mock("./scheduled-messages-readiness.service", () => ({ checkDetailsReady: vi.fn(async () => null) }));

import { getAutoMessageDefinition, resetRegisteredAutoMessages } from "../auto-messages.registry";
import { registerScheduledMessages } from "./scheduled-messages.register";

afterEach(() => {
  resetRegisteredAutoMessages();
});

describe("registered definitions", () => {
  it("replaces the three placeholders: template delivery, available, ranges per the plan", () => {
    resetRegisteredAutoMessages();
    registerScheduledMessages();
    const q = getAutoMessageDefinition("quote_follow_up");
    const w = getAutoMessageDefinition("welcome_home");
    const b = getAutoMessageDefinition("birthday");
    expect([q.name, w.name, b.name]).toEqual(["Quote follow-up", "Welcome home", "Birthday wishes"]);
    expect([q.delivery, w.delivery, b.delivery]).toEqual(["template", "template", "template"]);
    expect([q.available, w.available, b.available]).toEqual([true, true, true]);
    expect(q.days).toEqual({ min: 1, max: 30, default: 2 });
    expect(w.days).toEqual({ min: 0, max: 14, default: 1 });
    expect(b.days).toBeNull();
    expect(q.timing(null)).toEqual({ kind: "days_after", days: 2, anchor: "quote_sent" });
    expect(w.timing(3)).toEqual({ kind: "days_after", days: 3, anchor: "return" });
    expect(b.timing(null)).toEqual({ kind: "on_date", anchor: "birthday" });
    expect(getAutoMessageDefinition("out_of_hours").available).toBe(false);
  });

  it("has no scheduler gate: the agency's switch is the only on/off control", () => {
    resetRegisteredAutoMessages();
    registerScheduledMessages();
    for (const key of ["quote_follow_up", "welcome_home", "birthday"] as const) {
      expect(getAutoMessageDefinition(key).isSchedulerEnabled).toBeUndefined();
    }
  });

  it("each has readiness and a coming-up provider", () => {
    resetRegisteredAutoMessages();
    registerScheduledMessages();
    for (const key of ["quote_follow_up", "welcome_home", "birthday"] as const) {
      const def = getAutoMessageDefinition(key);
      expect(def.checkReady).toBeTypeOf("function");
      expect(def.upcoming).toBeTypeOf("function");
    }
  });
});
