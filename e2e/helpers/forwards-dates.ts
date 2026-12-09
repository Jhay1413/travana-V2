/** Pure calendar helpers for the Forwards expectations (YYYY-MM-DD / YYYY-MM strings, UTC arithmetic). No browser, no database: also imported by london.test.ts (vitest). */
import { ukDateString } from "../../server/v2/utils/london-dates";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const pad = (n: number) => String(n).padStart(2, "0");

export const londonToday = () => ukDateString(new Date());

/** YYYY-MM-DD plus whole days. */
export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** YYYY-MM plus whole months. */
export function addMonths(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
}

export const firstDay = (key: string) => `${key}-01`;

export function lastDay(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${key}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}

/** The day `n` of a month (clamped to its length is never needed: callers use days up to 28). */
export const dayOf = (key: string, n: number) => `${key}-${pad(n)}`;

/** The 12 payment months starting with the current London month. */
export function rollingKeys(today = londonToday()): string[] {
  const first = today.slice(0, 7);
  return Array.from({ length: 12 }, (_, i) => addMonths(first, i));
}

export const monthName = (key: string) => MONTH_NAMES[Number(key.slice(5, 7)) - 1];
export const monthLabel = (key: string) => `${monthName(key)} ${key.slice(0, 4)}`;
export const weekdayShort = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return WEEKDAY_SHORT[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

/** "A, B and C": how the targets step lists months (up to four). */
export function listText(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
