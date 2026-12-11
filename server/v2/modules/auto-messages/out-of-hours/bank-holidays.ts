/**
 * UK (England and Wales) bank holidays, worked out from the calendar rules so nothing has to be maintained each
 * year. Pure: no clock, no I/O. Dates are "YYYY-MM-DD" strings (UK calendar dates).
 *
 * One-off moves and extra days (VE Day 2020, the 2022 Jubilee and state funeral, the 2023 Coronation) are listed
 * explicitly below. Future one-offs need adding to ONE_OFF_ADDED / ONE_OFF_REMOVED.
 */

const pad = (n: number): string => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number): string => `${y}-${pad(m)}-${pad(d)}`;

/** Day of week of a calendar date: 0 = Sunday ... 6 = Saturday. */
function weekday(y: number, m: number, d: number): number {
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Calendar arithmetic that rolls over months and years (UTC, so immune to clock changes). */
function shift(y: number, m: number, d: number, days: number): { y: number; m: number; d: number } {
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** Easter Sunday (anonymous Gregorian algorithm). */
export function easterSunday(year: number): { m: number; d: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { m: month, d: day };
}

/** The first (nth = 1) or last (nth = -1) Monday of a month. */
function mondayOfMonth(year: number, month: number, nth: 1 | -1): { y: number; m: number; d: number } {
  if (nth === 1) {
    const offset = (8 - weekday(year, month, 1)) % 7; // days until Monday
    return { y: year, m: month, d: 1 + offset };
  }
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const back = (weekday(year, month, last) + 6) % 7; // days since Monday
  return { y: year, m: month, d: last - back };
}

/** Days that were moved or added by proclamation, as exceptions to the rules above. */
const ONE_OFF_REMOVED = new Set(["2020-05-04", "2022-05-30"]);
const ONE_OFF_ADDED = ["2020-05-08", "2022-06-02", "2022-06-03", "2022-09-19", "2023-05-08"];

function build(year: number): Set<string> {
  const out = new Set<string>();
  const add = (p: { y: number; m: number; d: number }): void => {
    out.add(iso(p.y, p.m, p.d));
  };

  // New Year's Day: Saturday or Sunday moves to the Monday.
  const ny = weekday(year, 1, 1);
  add(ny === 6 ? { y: year, m: 1, d: 3 } : ny === 0 ? { y: year, m: 1, d: 2 } : { y: year, m: 1, d: 1 });

  // Good Friday and Easter Monday.
  const easter = easterSunday(year);
  add(shift(year, easter.m, easter.d, -2));
  add(shift(year, easter.m, easter.d, 1));

  // Early May (first Monday), Spring (last Monday of May), Summer (last Monday of August).
  add(mondayOfMonth(year, 5, 1));
  add(mondayOfMonth(year, 5, -1));
  add(mondayOfMonth(year, 8, -1));

  // Christmas Day and Boxing Day, with substitute days when they fall on a weekend.
  const xmas = weekday(year, 12, 25);
  if (xmas === 6) {
    add({ y: year, m: 12, d: 27 }); // Christmas Saturday -> Monday
    add({ y: year, m: 12, d: 28 }); // Boxing Day Sunday -> Tuesday
  } else if (xmas === 0) {
    add({ y: year, m: 12, d: 26 }); // Boxing Day Monday
    add({ y: year, m: 12, d: 27 }); // Christmas Sunday -> Tuesday
  } else if (xmas === 5) {
    add({ y: year, m: 12, d: 25 });
    add({ y: year, m: 12, d: 28 }); // Boxing Day Saturday -> Monday
  } else {
    add({ y: year, m: 12, d: 25 });
    add({ y: year, m: 12, d: 26 });
  }

  for (const day of ONE_OFF_REMOVED) if (day.startsWith(`${year}-`)) out.delete(day);
  for (const day of ONE_OFF_ADDED) if (day.startsWith(`${year}-`)) out.add(day);
  return out;
}

const cache = new Map<number, Set<string>>();

/** All bank holidays of one year as "YYYY-MM-DD". */
export function ukBankHolidays(year: number): ReadonlySet<string> {
  let found = cache.get(year);
  if (!found) {
    found = build(year);
    cache.set(year, found);
  }
  return found;
}

/** Is this UK calendar date ("YYYY-MM-DD") a bank holiday in England and Wales? */
export function isUkBankHoliday(isoDate: string): boolean {
  const year = Number(isoDate.slice(0, 4));
  if (!Number.isInteger(year)) return false;
  return ukBankHolidays(year).has(isoDate);
}
