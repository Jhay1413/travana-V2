import { describe, it, expect } from "vitest";
import { keyParamsValidator, quietHoursValidator, switchValidator, updateAutoMessageValidator } from "./auto-messages.validator";

const update = (key: string, body: unknown) => updateAutoMessageValidator.safeParse({ params: { key }, body });

describe("auto-messages validators", () => {
  it("accepts the thirteen keys and rejects anything else (the old balance_reminder is gone)", () => {
    for (const key of ["booking_confirmation", "portal_ready", "departure_reminder", "portal_sign_in", "quote_follow_up", "welcome_home", "birthday", "out_of_hours", "balance_chase_1", "balance_chase_2", "balance_chase_final", "balance_new_date"]) {
      expect(keyParamsValidator.safeParse({ params: { key } }).success).toBe(true);
    }
    expect(keyParamsValidator.safeParse({ params: { key: "quiet-hours" } }).success).toBe(false);
    expect(keyParamsValidator.safeParse({ params: { key: "balance_reminder" } }).success).toBe(false);
  });

  it("days must be a whole number from 0 to 365", () => {
    expect(update("departure_reminder", { days: 0 }).success).toBe(true);
    expect(update("departure_reminder", { days: 365 }).success).toBe(true);
    expect(update("departure_reminder", { days: 366 }).success).toBe(false);
    expect(update("departure_reminder", { days: -1 }).success).toBe(false);
    expect(update("departure_reminder", { days: 1.5 }).success).toBe(false);
  });

  it("SMS text is 1..480 characters and GSM-safe", () => {
    expect(update("out_of_hours", { smsBody: "We are closed. Back at 9." }).success).toBe(true);
    expect(update("out_of_hours", { smsBody: "   " }).success).toBe(false);
    expect(update("out_of_hours", { smsBody: "a".repeat(481) }).success).toBe(false);
    expect(update("out_of_hours", { smsBody: "Closed \u{1F600}" }).success).toBe(false);
    expect(update("out_of_hours", { smsBody: "It’s closed" }).success).toBe(false);
  });

  it("template needs a safe name, a channel and a language; null clears it", () => {
    expect(update("birthday", { template: { name: "happy_birthday", channelId: "c1", language: "en_GB" } }).success).toBe(true);
    expect(update("birthday", { template: null }).success).toBe(true);
    expect(update("birthday", { template: { name: "Bad Name", channelId: "c1", language: "en_GB" } }).success).toBe(false);
    expect(update("birthday", { template: { name: "ok", channelId: "", language: "en_GB" } }).success).toBe(false);
  });

  it("rejects unknown fields (no recipient or org can be smuggled in) and empty updates", () => {
    expect(update("birthday", { orgId: "other" }).success).toBe(false);
    expect(update("birthday", { phone: "07700900123" }).success).toBe(false);
    expect(update("birthday", {}).success).toBe(false);
    expect(update("birthday", { channel: "telegram" }).success).toBe(false);
    expect(update("birthday", { sendAs: "agent", channel: "sms" }).success).toBe(true);
  });

  it("the switch and quiet-hours bodies take only a boolean on", () => {
    expect(switchValidator.safeParse({ params: { key: "birthday" }, body: { on: true } }).success).toBe(true);
    expect(switchValidator.safeParse({ params: { key: "birthday" }, body: { on: "yes" } }).success).toBe(false);
    expect(switchValidator.safeParse({ params: { key: "birthday" }, body: { on: true, orgId: "x" } }).success).toBe(false);
    expect(quietHoursValidator.safeParse({ body: { on: false } }).success).toBe(true);
    expect(quietHoursValidator.safeParse({ body: {} }).success).toBe(false);
  });
});
