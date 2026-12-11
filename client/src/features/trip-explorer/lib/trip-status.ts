import {
  TRIP_KINDS,
  TRIP_STATUSES,
  TRIP_STATUS_LABELS,
  type TripKind,
  type TripStatusKey,
} from "@shared/trip-explorer/trip-explorer.contract";

/** [background, text] for a status pill. One map: change a colour here and it changes everywhere. */
export type PillColours = readonly [string, string];

const BLUE: PillColours = ["#DBEAFE", "#1D4ED8"];
const INDIGO: PillColours = ["#E0E7FF", "#3730A3"];
const AMBER: PillColours = ["#FEF3C7", "#92400E"];
const GREEN: PillColours = ["#D1FAE5", "#047857"];
const GREY: PillColours = ["#F1F4F8", "#4B5563"];

export const STATUS_COLOURS: Record<string, PillColours> = {
  "enquiry:NEW_LEAD": BLUE,
  "enquiry:ACTIVE": AMBER,
  "enquiry:LOST": GREY,
  "enquiry:INACTIVE": GREY,
  "enquiry:EXPIRED": GREY,
  "quote:quoted": INDIGO,
  "quote:in_play": AMBER,
  "quote:lost": GREY,
  "quote:archived": GREY,
  "booking:BOOKED": GREEN,
  "booking:LOST": GREY,
};

export function statusColours(status: string): PillColours {
  return STATUS_COLOURS[status] ?? GREY;
}

export function statusLabel(status: string): string {
  return TRIP_STATUS_LABELS[status] ?? status.split(":").pop() ?? status;
}

/** Labels more than one stored status shares ("Lost" is on all three kinds). */
const SHARED_LABELS: ReadonlySet<string> = (() => {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const label of Object.values(TRIP_STATUS_LABELS)) (seen.has(label) ? shared : seen).add(label);
  return shared;
})();

/** "Lost" when one kind is showing; "Lost (quote)" only for kind "all", where a plain "Lost" would be ambiguous. */
export function statusLabelFor(status: string, kind: TripKind | "all"): string {
  const label = statusLabel(status);
  return kind === "all" && SHARED_LABELS.has(label) ? `${label} (${status.slice(0, status.indexOf(":"))})` : label;
}

/** kind label, plural, dot colour, pill background, pill text. */
export interface KindMeta {
  label: string;
  plural: string;
  dot: string;
  pillBg: string;
  pillText: string;
}

export const KIND_META: Record<TripKind, KindMeta> = {
  enquiry: { label: "Enquiry", plural: "Enquiries", dot: "#3B82F6", pillBg: "#DBEAFE", pillText: "#1D4ED8" },
  quote: { label: "Quote", plural: "Quotes", dot: "#F59E0B", pillBg: "#FEF3C7", pillText: "#92400E" },
  booking: { label: "Booking", plural: "Bookings", dot: "#10B981", pillBg: "#D1FAE5", pillText: "#047857" },
};

/** Every stored status key of a kind (or of all kinds), in display order. */
export function statusKeys(kind: TripKind | "all"): TripStatusKey[] {
  const kinds: readonly TripKind[] = kind === "all" ? TRIP_KINDS : [kind];
  return kinds.flatMap((k) => TRIP_STATUSES[k].map((value): TripStatusKey => `${k}:${value}`));
}

/** A filter chip: one label can stand for several stored statuses ("Lost" is on all three kinds). */
export interface StatusOption {
  id: string;
  label: string;
  keys: TripStatusKey[];
}

export function statusOptions(kind: TripKind | "all"): StatusOption[] {
  const byLabel = new Map<string, StatusOption>();
  for (const key of statusKeys(kind)) {
    const label = statusLabel(key);
    const existing = byLabel.get(label);
    if (existing) existing.keys.push(key);
    else byLabel.set(label, { id: label.toLowerCase().replace(/\s+/g, "-"), label, keys: [key] });
  }
  return [...byLabel.values()];
}

/** Adds the option's statuses, or removes them all when every one is already selected. */
export function toggleStatusOption(selected: readonly TripStatusKey[], option: StatusOption): TripStatusKey[] {
  const allOn = option.keys.every((k) => selected.includes(k));
  if (allOn) return selected.filter((k) => !option.keys.includes(k));
  return [...selected, ...option.keys.filter((k) => !selected.includes(k))];
}

export function isStatusOptionOn(selected: readonly TripStatusKey[], option: StatusOption): boolean {
  return option.keys.some((k) => selected.includes(k));
}

/** Number of status chips switched on (a chip that covers three kinds counts once). */
export function selectedStatusChips(kind: TripKind | "all", selected: readonly TripStatusKey[]): number {
  return statusOptions(kind).filter((o) => isStatusOptionOn(selected, o)).length;
}
