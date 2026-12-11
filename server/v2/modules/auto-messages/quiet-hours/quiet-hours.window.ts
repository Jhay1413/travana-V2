import { toUkWallClock, ukLocalToUtc } from "../../../utils/uk-time";

// The quiet-hours window: 21:00 to 08:00 UK time (Europe/London, so it follows summer and winter time). Pure: the clock
// is always passed in.

export const QUIET_FROM_HOUR = 21;
export const QUIET_TO_HOUR = 8;
export const QUIET_TIMEZONE = "Europe/London";

/** Is this instant inside quiet hours? 20:59 no, 21:00 yes, 07:59 yes, 08:00 no (UK wall-clock time). */
export function isQuietTime(instant: Date): boolean {
  const { hour } = toUkWallClock(instant);
  return hour >= QUIET_FROM_HOUR || hour < QUIET_TO_HOUR;
}

/** The next 08:00 UK strictly after the instant: this morning when it is before 08:00, otherwise tomorrow's. */
export function nextQuietEnd(instant: Date): Date {
  const w = toUkWallClock(instant);
  const todayEight = ukLocalToUtc({ year: w.year, month: w.month, day: w.day, hour: QUIET_TO_HOUR, minute: 0, second: 0 });
  if (todayEight.getTime() > instant.getTime()) return todayEight;
  return ukLocalToUtc({ year: w.year, month: w.month, day: w.day + 1, hour: QUIET_TO_HOUR, minute: 0, second: 0 });
}
