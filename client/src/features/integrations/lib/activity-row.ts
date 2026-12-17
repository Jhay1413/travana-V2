import type { ActivityEvent, ActivityKind } from "@shared/integrations/integrations-activity.contract";
import { formatActivityTime } from "./activity-time";

export type ActivityResult = "ok" | "failed" | "check";

export const RESULT_PILLS: Record<ActivityResult, { label: string; bg: string; fg: string }> = {
  ok: { label: "Done", bg: "#D1FAE5", fg: "#047857" },
  failed: { label: "Failed", bg: "#FEE2E2", fg: "#B91C1C" },
  check: { label: "Check", bg: "#FEF3C7", fg: "#92400E" },
};

/** How many rows the card shows (the server sends up to 20). */
export const ACTIVITY_ROWS_SHOWN = 7;

const RESULT: Record<ActivityKind, ActivityResult> = {
  connected: "ok",
  disconnected: "ok",
  auto_sent: "ok",
  reconnect_started: "check",
  lost_access: "failed",
  auto_not_sent: "failed",
};

/** What each message purpose is called in a sentence: [one, many]. */
const NOUNS: Record<string, [string, string]> = {
  booking_confirmation: ["booking confirmation", "booking confirmations"],
  portal_ready: ["Customer Hub message", "Customer Hub messages"],
  balance_reminder: ["balance reminder", "balance reminders"],
  balance_chase_1: ["1st balance reminder", "1st balance reminders"],
  balance_chase_2: ["2nd balance reminder", "2nd balance reminders"],
  balance_chase_final: ["final balance reminder", "final balance reminders"],
  balance_new_date: ["new due date message", "new due date messages"],
  departure_reminder: ["departure reminder", "departure reminders"],
  portal_sign_in: ["sign-in link", "sign-in links"],
  quote_follow_up: ["quote follow-up", "quote follow-ups"],
  welcome_home: ["welcome-home message", "welcome-home messages"],
  birthday: ["birthday message", "birthday messages"],
  out_of_hours: ["out-of-hours reply", "out-of-hours replies"],
};

export function purposeNoun(purpose: string | undefined, count: number): string {
  const entry = purpose ? NOUNS[purpose] : undefined;
  if (entry) return count === 1 ? entry[0] : entry[1];
  const plain = (purpose ?? "message").replace(/_/g, " ");
  return count === 1 ? plain : `${plain}s`;
}

export function activityText(e: ActivityEvent): string {
  const by = e.actorName ? ` by ${e.actorName}` : "";
  switch (e.kind) {
    case "connected":
      return e.accountName ? `connected: ${e.accountName}` : "connected";
    case "lost_access":
      return e.accountName ? `${e.accountName} lost access` : "lost access";
    case "reconnect_started":
      return `reconnect started${by}`;
    case "disconnected":
      return `${e.accountName ? `${e.accountName} was` : "an account was"} disconnected${by}`;
    case "auto_sent": {
      const n = e.count ?? 1;
      return `${n} ${purposeNoun(e.purpose, n)} sent`;
    }
    case "auto_not_sent": {
      const n = e.count ?? 1;
      return `could not send ${n} ${purposeNoun(e.purpose, n)}`;
    }
  }
}

export interface ActivityRowView {
  id: string;
  time: string;
  name: string;
  what: string;
  result: ActivityResult;
}

export function activityRows(events: ActivityEvent[] | undefined, now: Date = new Date()): ActivityRowView[] {
  return (events ?? []).slice(0, ACTIVITY_ROWS_SHOWN).map((e) => ({
    id: e.id,
    time: formatActivityTime(e.at, now),
    name: e.channelLabel,
    what: activityText(e),
    result: RESULT[e.kind],
  }));
}
