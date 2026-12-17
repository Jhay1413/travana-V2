import { describe, it, expect, beforeEach } from "vitest";
import {
  AUTO_MESSAGE_KEYS,
  getAutoMessageDefinition,
  listAutoMessageDefinitions,
  registerAutoMessage,
  resetRegisteredAutoMessages,
} from "./auto-messages.registry";

beforeEach(() => resetRegisteredAutoMessages());

describe("auto message registry", () => {
  it("lists all nine messages in page order", () => {
    expect(listAutoMessageDefinitions().map((d) => d.key)).toEqual([...AUTO_MESSAGE_KEYS]);
  });

  it("the four newer messages start as unavailable placeholders", () => {
    for (const key of ["quote_follow_up", "welcome_home", "birthday", "out_of_hours"] as const) {
      expect(getAutoMessageDefinition(key).available).toBe(false);
    }
    expect(getAutoMessageDefinition("out_of_hours").delivery).toBe("text");
  });

  it("registering replaces the placeholder", () => {
    registerAutoMessage({ key: "welcome_home", name: "Welcome home", delivery: "template", timing: (d) => ({ kind: "days_after", days: d ?? 1, anchor: "return" }), days: { min: 0, max: 14, default: 1 }, available: true });
    expect(getAutoMessageDefinition("welcome_home").available).toBe(true);
    expect(getAutoMessageDefinition("welcome_home").timing(4)).toEqual({ kind: "days_after", days: 4, anchor: "return" });
  });

  it("the five built-in messages cannot be registered over", () => {
    expect(() => registerAutoMessage({ ...getAutoMessageDefinition("booking_confirmation") })).toThrow(/built in/);
  });

  it("the old automatic Balance reminder is gone; the four staff-sent balance messages have no switch and no timing", () => {
    expect(() => getAutoMessageDefinition("balance_reminder" as never)).toThrow(/no definition/);
    expect(AUTO_MESSAGE_KEYS).not.toContain("balance_reminder");
    for (const key of ["balance_chase_1", "balance_chase_2", "balance_chase_final", "balance_new_date"] as const) {
      const def = getAutoMessageDefinition(key);
      expect(def).toMatchObject({ staffSent: true, available: true, days: null });
      expect(def.timing(null)).toEqual({ kind: "event", text: "Sent by staff from the Balances page" });
      expect(AUTO_MESSAGE_KEYS).toContain(key);
    }
  });

  it("reminder timing is days before departure; the departure sweep flag drives their scheduler", () => {
    expect(getAutoMessageDefinition("departure_reminder").timing(14)).toEqual({ kind: "days_before", days: 14, anchor: "departure" });
    const prior = process.env.SMS_DEPARTURE_SWEEP_ENABLED;
    process.env.SMS_DEPARTURE_SWEEP_ENABLED = "true";
    expect(getAutoMessageDefinition("departure_reminder").isSchedulerEnabled?.()).toBe(true);
    process.env.SMS_DEPARTURE_SWEEP_ENABLED = "1";
    expect(getAutoMessageDefinition("departure_reminder").isSchedulerEnabled?.()).toBe(false);
    if (prior === undefined) delete process.env.SMS_DEPARTURE_SWEEP_ENABLED;
    else process.env.SMS_DEPARTURE_SWEEP_ENABLED = prior;
  });
});
