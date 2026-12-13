import { CHANNEL_SUB, channelCopy } from "./channel-copy";
import type { TypeSummary } from "./channel-view";

export type ShowFilter = "all" | "on" | "off";

export const SHOW_OPTIONS: ReadonlyArray<{ id: ShowFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "on", label: "Connected" },
  { id: "off", label: "Not connected" },
];

/** "Connected" = any type with a working account or one that needs a look; "Not connected" = the rest (no account, or only inactive accounts). Search matches name, "Messaging apps" and the description. */
export function filterSummaries(list: TypeSummary[], opts: { query: string; show: ShowFilter }): TypeSummary[] {
  const q = opts.query.trim().toLowerCase();
  return list.filter((s) => {
    const notConnected = s.state === "off" || s.state === "inactive";
    if (opts.show === "on" && notConnected) return false;
    if (opts.show === "off" && !notConnected) return false;
    if (!q) return true;
    return `${s.label} ${CHANNEL_SUB} ${channelCopy(s.type).description}`.toLowerCase().includes(q);
  });
}

/** The first channel type needing attention, else the first channel type. */
export function defaultSelection(list: TypeSummary[]): string | null {
  return (list.find((s) => s.broken.length > 0) ?? list[0])?.type ?? null;
}

/** The person's pick while that type still exists, else the default. */
export function effectiveSelection(list: TypeSummary[], picked: string | null): string | null {
  return picked !== null && list.some((s) => s.type === picked) ? picked : defaultSelection(list);
}
