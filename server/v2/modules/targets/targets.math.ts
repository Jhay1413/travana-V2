import { toUkWallClock, ukLocalToUtc } from "../../utils/uk-time";
import type { AverageBasisRow, BookingsAverage } from "./targets.types";

/** Stretch % a row shows when none is stored. Same value as the client's DEFAULT_STRETCH. */
export const DEFAULT_STRETCH_PERCENT = 10;

export interface AverageWindow {
  /** London dates, both inclusive. */
  from: string;
  to: string;
  /** [start, end) as instants: London midnight of `from` up to London midnight after `to` (so future-dated bookings are out). */
  start: Date;
  end: Date;
}

const ymd = (d: Date): string => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;

/**
 * The rolling last 12 months in London, ending today inclusive: from the day after today's date one year ago
 * (a booking made exactly 12 months ago today is just outside) to today. 29 Feb clamps to 28 Feb a year earlier.
 */
export function averageWindow(now: Date): AverageWindow {
  const w = toUkWallClock(now);
  const sameDayLastYear = new Date(Date.UTC(w.year - 1, w.month - 1, w.day));
  if (sameDayLastYear.getUTCMonth() !== w.month - 1) sameDayLastYear.setTime(Date.UTC(w.year - 1, w.month, 0));
  const from = new Date(sameDayLastYear.getTime() + 86_400_000);
  const toDate = new Date(Date.UTC(w.year, w.month - 1, w.day));
  const start = ukLocalToUtc({ year: from.getUTCFullYear(), month: from.getUTCMonth() + 1, day: from.getUTCDate(), hour: 0, minute: 0, second: 0 });
  const end = ukLocalToUtc({ year: w.year, month: w.month, day: w.day + 1, hour: 0, minute: 0, second: 0 });
  return { from: ymd(from), to: ymd(toDate), start, end };
}

/** Plain mean of the rows' profit over the rows' bookings; null when there are no bookings or the mean is not above 0. */
export function summariseAverage(rows: readonly AverageBasisRow[], window: Pick<AverageWindow, "from" | "to">): BookingsAverage {
  const profit = rows.reduce((s, r) => s + r.profit, 0);
  const bookingsCounted = rows.reduce((s, r) => s + r.bookings, 0);
  const mean = bookingsCounted > 0 ? profit / bookingsCounted : null;
  return {
    profitPerBooking: mean !== null && mean > 0 ? mean : null,
    bookingsCounted,
    profitTotal: profit,
    from: window.from,
    to: window.to,
  };
}

export interface SellerCandidate {
  branchId: string;
  userId: string;
  name: string;
  /** The membership role in the shop (branch_members.org_role). */
  orgRole: string;
  /** Invited, not accepted yet. */
  pending?: boolean;
}

/**
 * Who sells in a shop: active members and pending invites whose membership role is "agent", or who hold the agent role in the organisation
 * as well (a manager or owner who also sells). Someone with only branch_manager / org_admin / social_media_manager /
 * referral roles is not a seller. `candidates` must already be the shop's active members and pending invites (removed and
 * suspended people are not candidates); a person in two shops is a candidate, and so a seller, in each.
 */
export function pickSellers(candidates: readonly SellerCandidate[], agentRoleUserIds: ReadonlySet<string>): Array<{ branchId: string; userId: string; name: string; pending?: true }> {
  return candidates
    .filter((c) => c.orgRole === "agent" || agentRoleUserIds.has(c.userId))
    .map((c) => ({ branchId: c.branchId, userId: c.userId, name: c.name.trim(), ...(c.pending ? { pending: true as const } : {}) }));
}
