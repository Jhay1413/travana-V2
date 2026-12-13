import { formatUkDay } from "./activity-time";
import { accountName, type TypeSummary } from "./channel-view";

export interface AttentionRow {
  channelId: string;
  type: string;
  /** Whether the agency can still connect this type; when false there is no Reconnect / Finish setup button. */
  connectable: boolean;
  channelLabel: string;
  accountName: string;
  problem: string;
  /** "Reconnect" for a lost login, "Finish setup" for unfinished setup. */
  fixLabel: "Reconnect" | "Finish setup";
}

/** One row per broken ACCOUNT, in the page's channel order. */
export function attentionRows(summaries: TypeSummary[]): AttentionRow[] {
  return summaries.flatMap((s) =>
    s.broken.map((a): AttentionRow => {
      const lost = a.pill === "error";
      const when = lost && a.lostAt ? formatUkDay(a.lostAt) : "";
      return {
        channelId: a.channel.id,
        type: s.type,
        connectable: s.connectable,
        channelLabel: s.label,
        accountName: accountName(a.channel),
        problem: lost ? (when ? `Lost access on ${when}` : "Lost access") : "Setup isn't finished",
        fixLabel: lost ? "Reconnect" : "Finish setup",
      };
    }),
  );
}
