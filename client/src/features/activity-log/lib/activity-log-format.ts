import type { ActivityLogItem } from "@shared/activity-log/activity-log.contract";

const WHEN = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "15 Dec, 14:32" in UK time, whatever the viewer's own time zone. */
export function formatWhen(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : WHEN.format(date);
}

/** Who did it. A Super Admin acting inside the agency is marked; a failed sign-in has no signed-in person. */
export function whoText(item: Pick<ActivityLogItem, "actorName" | "impersonated" | "action">): string {
  const name = item.actorName?.trim() || (item.action === "auth.sign_in_failed" ? "Not signed in" : "Someone");
  return item.impersonated ? `${name} (Super Admin)` : name;
}

/** What it was done to: the summary sentence, else the label of the thing. */
export function whatText(item: Pick<ActivityLogItem, "summary" | "entityLabel" | "label">): string {
  return item.summary?.trim() || item.entityLabel?.trim() || item.label;
}

const OUTCOME: Record<string, string> = { sent: "sent", fallback: "opened on their own phone", not_sent: "not sent" };

/** Small facts from the metadata (fields changed, channel, counts): never the contents of anything. */
export function detailsText(item: Pick<ActivityLogItem, "metadata" | "orgName">, showAgency = false): string {
  const parts: string[] = [];
  if (showAgency && item.orgName) parts.push(item.orgName);
  const m = item.metadata ?? {};
  if (Array.isArray(m.fields) && m.fields.length > 0) parts.push(`Changed: ${m.fields.filter((f): f is string => typeof f === "string").join(", ")}`);
  if (typeof m.channel === "string") parts.push(`Channel: ${m.channel}`);
  if (typeof m.outcome === "string") parts.push(`Result: ${OUTCOME[m.outcome] ?? m.outcome}`);
  if (typeof m.rows === "number") parts.push(`${m.rows} rows`);
  if (typeof m.recipients === "number") parts.push(`${m.recipients} recipients`);
  if (typeof m.stage === "string") parts.push(`Stage: ${m.stage}`);
  if (typeof m.on === "boolean") parts.push(m.on ? "Switched on" : "Switched off");
  return parts.join(" · ");
}
