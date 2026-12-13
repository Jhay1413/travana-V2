import type { TypeSummary } from "./channel-view";

export type TileId = "connected" | "attention" | "accounts" | "auto-sent";
export type TileTone = "amber" | "good" | "bad" | "plain";

export interface IntegrationsTile {
  id: TileId;
  label: string;
  value: string;
  sub: string;
  tone: TileTone;
}

const names = (list: TypeSummary[]): string => list.map((s) => s.label).join(", ");

/**
 * The four hero tiles, from real data only. `autoSent` is undefined while the activity numbers have not loaded
 * (or could not): the tile then shows a dash, never a made-up zero.
 */
export function buildTiles(summaries: TypeSummary[], autoSent: number | undefined, loading: boolean): IntegrationsTile[] {
  if (loading) {
    return [
      { id: "connected", label: "Channels connected", value: "—", sub: "", tone: "amber" },
      { id: "attention", label: "Needs attention", value: "—", sub: "", tone: "plain" },
      { id: "accounts", label: "Accounts connected", value: "—", sub: "", tone: "plain" },
      { id: "auto-sent", label: "Automatic messages this week", value: autoSent === undefined ? "—" : String(autoSent), sub: "Sent by Travana", tone: "plain" },
    ];
  }
  const connected = summaries.filter((s) => s.working > 0);
  // Only types with no account at all are "not connected"; a type that lost access is "Not working", not "not connected".
  const notConnected = summaries.filter((s) => s.state === "off");
  // A type whose accounts are all inactive has an account: it is named separately, never as "not connected".
  const inactive = summaries.filter((s) => s.state === "inactive");
  const notes = [notConnected.length > 0 ? `${names(notConnected)} not connected` : "", inactive.length > 0 ? `${names(inactive)} inactive` : ""].filter(Boolean);
  const attention = summaries.filter((s) => s.broken.length > 0);
  const accounts = summaries.reduce((n, s) => n + s.working, 0);
  return [
    {
      id: "connected",
      label: "Channels connected",
      value: `${connected.length} of ${summaries.length}`,
      sub: notes.length > 0 ? notes.join(" · ") : "All connected",
      tone: "amber",
    },
    {
      id: "attention",
      label: "Needs attention",
      value: String(attention.length),
      sub: attention.length > 0 ? names(attention) : "Everything is working",
      tone: attention.length > 0 ? "bad" : "good",
    },
    { id: "accounts", label: "Accounts connected", value: String(accounts), sub: "Across every channel", tone: "plain" },
    { id: "auto-sent", label: "Automatic messages this week", value: autoSent === undefined ? "—" : String(autoSent), sub: "Sent by Travana", tone: "plain" },
  ];
}
