import type { CatalogueAction, CatalogueChange } from "../types";

const UK_DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "15 Dec 2026, 14:05" in UK time, or "—" when there is no date. */
export function formatUkWhen(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : UK_DATE_TIME.format(d);
}

export const ACTION_LABEL: Record<CatalogueAction, string> = { create: "Added", update: "Edited", delete: "Deleted" };

/** "resorts_id" -> "Resort", "country_name" -> "Country name". */
export function fieldLabel(key: string): string {
  let base = key.replace(/_id$/, "");
  if (key.endsWith("_id") && base.endsWith("s")) base = base.slice(0, -1);
  const text = base.replace(/_/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : key;
}

function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "empty";
  if (typeof value === "string") return `"${value.length > 40 ? `${value.slice(0, 37)}…` : value}"`;
  return String(value);
}

const MAX_SHOWN = 3;

/** "Name from "A" to "B"; Resort changed" for an edit; "" for adds and deletes. */
export function summariseChanges(change: Pick<CatalogueChange, "action" | "changedFields">): string {
  if (change.action !== "update" || !change.changedFields) return "";
  const parts = Object.entries(change.changedFields).map(([key, { from, to }]) =>
    key.endsWith("_id") ? `${fieldLabel(key)} changed` : `${fieldLabel(key)} from ${show(from)} to ${show(to)}`,
  );
  if (parts.length <= MAX_SHOWN) return parts.join("; ");
  return `${parts.slice(0, MAX_SHOWN).join("; ")}; +${parts.length - MAX_SHOWN} more`;
}
