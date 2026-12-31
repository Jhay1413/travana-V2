// Pure text helpers of the post boards (Community posts, Deal finder, Social posts).

const LONDON = "Europe/London";
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

interface LondonDate {
  y: number;
  m: number;
  d: number;
  h: number;
  min: number;
}

const londonFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: LONDON,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function londonDate(date: Date): LondonDate {
  const parts: Record<string, number> = {};
  for (const part of londonFormat.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return { y: parts.year ?? 0, m: parts.month ?? 1, d: parts.day ?? 1, h: parts.hour ?? 0, min: parts.minute ?? 0 };
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** "Wed 16 Dec 2026" in London time (the hero's date). */
export function todayText(now: Date = new Date()): string {
  const l = londonDate(now);
  const weekday = WEEKDAYS[new Date(Date.UTC(l.y, l.m - 1, l.d)).getUTCDay()];
  return `${weekday} ${l.d} ${MONTHS[l.m - 1]} ${l.y}`;
}

/**
 * When a post was received: "Just now", "N minutes ago", "Nh ago" (same London day), "Yesterday at 09:30",
 * else "Mon 14 Dec at 09:30" (the weekday only within the last week).
 */
export function postedAgo(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "";
  const minutes = Math.max(0, Math.floor((now.getTime() - then.getTime()) / 60000));
  if (minutes < 60) return minutes < 2 ? "Just now" : `${minutes} minutes ago`;
  const a = londonDate(then);
  const b = londonDate(now);
  const dayDiff = Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000);
  if (dayDiff <= 0) return `${Math.floor(minutes / 60)}h ago`;
  const time = `${pad2(a.h)}:${pad2(a.min)}`;
  if (dayDiff === 1) return `Yesterday at ${time}`;
  const weekday = WEEKDAYS[new Date(Date.UTC(a.y, a.m - 1, a.d)).getUTCDay()];
  return `${dayDiff < 7 ? `${weekday} ` : ""}${a.d} ${MONTHS[a.m - 1]} at ${time}`;
}

/** "£1,299" (whole pounds), or "—" when there is no usable price. */
export function gbpWhole(value: string | number | null | undefined): string {
  const n = typeof value === "number" ? value : parseFloat(value ?? "");
  return Number.isFinite(n) ? `£${Math.round(n).toLocaleString("en-GB")}` : "—";
}

/** Initials of every word in the name, up to three ("Tina Hay" -> "TH"). */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 3);
}

const AVATAR_COLOURS = ["#2D4262", "#B45309", "#047857", "#7C3AED", "#1D4ED8", "#BE185D", "#0E7490", "#4B5563"];

/** A stable colour for a name (same hash as the design). */
export function avatarColour(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 997;
  return AVATAR_COLOURS[h % AVATAR_COLOURS.length];
}

export function postsText(n: number): string {
  return `${n} ${n === 1 ? "post" : "posts"}`;
}

export function shownText(shown: number, total: number): string {
  return `Showing ${Math.min(shown, total)} of ${total}`;
}

export function shownPercent(shown: number, total: number): number {
  return Math.round((Math.min(shown, total) / Math.max(1, total)) * 100);
}
