import { describe, expect, it } from "vitest";
import {
  AUTO_MESSAGE_SWEEP_CRON,
  AUTO_MESSAGE_SWEEP_LOCK_KEY,
  AUTO_MESSAGE_SWEEP_TIMEZONE,
  shouldScheduleAutoMessageSweep,
} from "./scheduled-messages.schedule";
import { DEPARTURE_SWEEP_LOCK_KEY } from "../../sms/sms.cron";

describe("shouldScheduleAutoMessageSweep", () => {
  it("is on only in production", () => {
    expect(shouldScheduleAutoMessageSweep({ NODE_ENV: "production" })).toBe(true);
  });

  it("is off for development, test, unset and any other value", () => {
    for (const v of ["development", "test", "staging", "Production", ""]) {
      expect(shouldScheduleAutoMessageSweep({ NODE_ENV: v })).toBe(false);
    }
    expect(shouldScheduleAutoMessageSweep({})).toBe(false);
  });

  it("is not switched on by the departure sweep's flag", () => {
    expect(shouldScheduleAutoMessageSweep({ SMS_DEPARTURE_SWEEP_ENABLED: "true" })).toBe(false);
  });

  it("runs daily at 09:00 UK with its own lock", () => {
    expect(AUTO_MESSAGE_SWEEP_CRON).toBe("0 9 * * *");
    expect(AUTO_MESSAGE_SWEEP_TIMEZONE).toBe("Europe/London");
    expect(AUTO_MESSAGE_SWEEP_LOCK_KEY).not.toBe(DEPARTURE_SWEEP_LOCK_KEY);
  });
});
