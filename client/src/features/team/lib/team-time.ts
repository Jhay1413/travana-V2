/** Dates and the "last seen" line for the Teams & Roles page. Dates are shown in London time. */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** People seen less than this long ago count as online. */
export const ONLINE_WINDOW_MS = 5 * MIN;

type Style = { weekday?: "short" | "long"; day: "numeric"; month: "short" | "long"; year?: "numeric" };

function parts(d: Date, style: Style): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", ...style }).formatToParts(d)) {
    if (p.type !== "literal") out[p.type] = p.value;
  }
  return out;
}

/** "2026-12-09" or a full ISO timestamp to a Date; null when it is not a date. A bare day is read as midday UTC. */
export function parseDay(value: string | null | undefined): Date | null {
  if (!value) return null;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value.slice(0, 10)) && value.length === 10 ? `${value}T12:00:00Z` : value;
  const d = new Date(day);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Wed 9 Dec". Empty when the value is not a date. */
export function shortDay(value: string | null | undefined): string {
  const d = parseDay(value);
  if (!d) return "";
  const p = parts(d, { weekday: "short", day: "numeric", month: "short" });
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** "Sat 5 Dec 2026". Empty when the value is not a date. */
export function shortDate(value: string | null | undefined): string {
  const d = parseDay(value);
  if (!d) return "";
  const p = parts(d, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  return `${p.weekday} ${p.day} ${p.month} ${p.year}`;
}

/** "Tuesday 8 December 2026". */
export function longDate(d: Date): string {
  const p = parts(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return `${p.weekday} ${p.day} ${p.month} ${p.year}`;
}

export interface SeenInput {
  lastActiveAt: string | null;
  /** Set when they are on approved leave today. */
  leaveUntil: string | null;
  now: Date;
  /** Suspended people keep their activity line; leave does not apply to them. */
  paused?: boolean;
}

/**
 * The line under a name. Approved leave wins over activity ("Holiday until Wed 9 Dec"); otherwise
 * "Online now" (under 5 minutes), "Active N min ago", "Active N hr ago", "Active N days ago", or "Not seen yet".
 */
export function seenLine({ lastActiveAt, leaveUntil, now, paused = false }: SeenInput): string {
  if (!paused && leaveUntil) {
    const until = shortDay(leaveUntil);
    if (until) return `Holiday until ${until}`;
  }
  const at = lastActiveAt ? new Date(lastActiveAt).getTime() : Number.NaN;
  if (Number.isNaN(at)) return "Not seen yet";
  const diff = now.getTime() - at;
  if (diff < ONLINE_WINDOW_MS) return "Online now";
  if (diff < HOUR) return `Active ${Math.floor(diff / MIN)} min ago`;
  if (diff < DAY) return `Active ${Math.floor(diff / HOUR)} hr ago`;
  const days = Math.floor(diff / DAY);
  return `Active ${days} ${days === 1 ? "day" : "days"} ago`;
}

/** "Invite sent Sat 5 Dec"; just "Invite sent" when the date is unknown. */
export function inviteLine(invitedAt: string | null | undefined): string {
  const day = shortDay(invitedAt);
  return day ? `Invite sent ${day}` : "Invite sent";
}
