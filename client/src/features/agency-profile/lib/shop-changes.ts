import type { Branch, BranchInput, BranchOpeningHour, BranchOpeningPattern } from "@/features/organization";
import { ensureSevenDays } from "@/pages/agency/utils/branch-helpers";

/** The parts of a branch the Shops and hours tab edits. */
export interface ShopForm {
  name: string;
  phone: string;
  address: string;
  openingHours: BranchOpeningHour[];
}

export interface NewShop {
  key: string;
  form: ShopForm;
}

/** Unsaved work: edited branches by id, and shops not yet created. */
export interface ShopDrafts {
  edits: Record<string, ShopForm>;
  added: NewShop[];
}

export type ShopChange =
  | { kind: "update"; key: string; title: string; form: ShopForm; input: BranchInput }
  | { kind: "create"; key: string; title: string; form: ShopForm; input: BranchInput };

export const EMPTY_SHOP_DRAFTS: ShopDrafts = { edits: {}, added: [] };

/** Mirrors server/v2/modules/branch/branch-defaults.ts: Monday to Friday, 8 to 5. */
const DEFAULT_SHOP_HOURS: readonly Readonly<BranchOpeningHour>[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(
  (day, i) => ({ day, open: i < 5, openTime: "08:00", closeTime: "17:00" }),
);

export function newShopForm(): ShopForm {
  return { name: "", phone: "", address: "", openingHours: DEFAULT_SHOP_HOURS.map((h) => ({ ...h })) };
}

export function toShopForm(branch: Branch): ShopForm {
  return {
    name: branch.name,
    phone: branch.phone ?? "",
    address: branch.address ?? "",
    openingHours: ensureSevenDays(branch.openingHours),
  };
}

export function shopTitle(form: ShopForm): string {
  return form.name.trim() || "New location";
}

const hoursKey = (hours: BranchOpeningHour[]) =>
  JSON.stringify(hours.map((h) => [h.day, h.open, h.openTime, h.closeTime]));

/**
 * The opening pattern the ticked days amount to: Monday to Friday, Monday to Saturday or every day exactly,
 * else `otherwise`, else the closest of the three.
 */
export function patternForHours(hours: readonly BranchOpeningHour[], otherwise?: BranchOpeningPattern | null): BranchOpeningPattern {
  const days = ensureSevenDays([...hours]).map((h) => (h.open ? "1" : "0")).join("");
  if (days === "1111100") return "mon-fri";
  if (days === "1111110") return "mon-sat";
  if (days === "1111111") return "seven-days";
  if (otherwise) return otherwise;
  return days[6] === "1" ? "seven-days" : days[5] === "1" ? "mon-sat" : "mon-fri";
}

/** Only what differs from the saved branch, or null when nothing does. */
function shopPatch(branch: Branch, form: ShopForm): BranchInput | null {
  const saved = toShopForm(branch);
  const input: BranchInput = {};
  if (form.name.trim() !== saved.name.trim()) input.name = form.name.trim();
  if (form.phone.trim() !== saved.phone.trim()) input.phone = form.phone.trim() || null;
  if (form.address.trim() !== saved.address.trim()) input.address = form.address.trim() || null;
  if (hoursKey(form.openingHours) !== hoursKey(saved.openingHours)) {
    input.openingHours = form.openingHours;
    const pattern = patternForHours(form.openingHours, branch.openingPattern);
    if (pattern !== branch.openingPattern) input.openingPattern = pattern;
  }
  return Object.keys(input).length > 0 ? input : null;
}

/** The branch API calls a Save makes: updates first, then new shops. */
export function buildShopChanges(branches: readonly Branch[], drafts: ShopDrafts): ShopChange[] {
  const changes: ShopChange[] = [];
  for (const branch of branches) {
    const form = drafts.edits[branch.id];
    const input = form ? shopPatch(branch, form) : null;
    if (form && input) changes.push({ kind: "update", key: branch.id, title: shopTitle(form), form, input });
  }
  for (const { key, form } of drafts.added) {
    changes.push({
      kind: "create",
      key,
      title: shopTitle(form),
      form,
      input: {
        name: form.name.trim(),
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        openingHours: form.openingHours,
        openingPattern: patternForHours(form.openingHours),
        bankHolidaysOpen: false,
      },
    });
  }
  return changes;
}

/** Why the shops cannot be saved, or null. */
export function findShopProblem(changes: readonly ShopChange[]): string | null {
  const time = /^\d{2}:\d{2}$/;
  for (const change of changes) {
    if (!change.form.name.trim()) return "Give every shop a name before saving.";
    if (change.form.openingHours.some((h) => !time.test(h.openTime) || !time.test(h.closeTime))) {
      return `Check the opening times for ${change.title}.`;
    }
  }
  return null;
}
