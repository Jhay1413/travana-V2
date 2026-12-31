// What the "Update from iSell" confirm dialog and the small hint under the figures say. The server works out the figures.
import { pounds, shortDay } from "./isell-panel";
import type { IsellOverrideView } from "../types";

export interface OverrideChange {
  field: "total" | "commission" | "dueDate" | "discount" | "serviceCharge";
  label: string;
  from: string;
  to: string;
}

/** Each figure that will change, as "Travana now" and "iSell". A discount or service charge that is not zero becomes £0. */
export function overrideChanges(override: IsellOverrideView): OverrideChange[] {
  const { before, after } = override;
  if (!before || !after) return [];
  const out: OverrideChange[] = [];
  const money = (field: OverrideChange["field"], label: string, from: number, to: number) => {
    if (from !== to) out.push({ field, label, from: pounds(from), to: pounds(to) });
  };
  money("total", "Total price", before.totalPence, after.totalPence);
  money("commission", "Commission", before.commissionPence, after.commissionPence);
  if (before.dueDate !== after.dueDate) out.push({ field: "dueDate", label: "Balance due date", from: shortDay(before.dueDate), to: shortDay(after.dueDate) });
  money("discount", "Discount", before.discountPence, 0);
  money("serviceCharge", "Service charge", before.serviceChargePence, 0);
  return out;
}

/** Said in the dialog when a discount or service charge will become £0; null otherwise. */
export function overrideResetNote(override: IsellOverrideView): string | null {
  const b = override.before;
  if (!b) return null;
  const parts = [b.discountPence !== 0 ? "discount" : null, b.serviceChargePence !== 0 ? "service charge" : null].filter((p): p is string => p !== null);
  return parts.length > 0 ? `The ${parts.join(" and ")} on this booking will become £0.` : null;
}

/** Why there is no button, when staff can do something about it (read the profit, or fix the extras); else nothing. */
export function profitHint(override: IsellOverrideView): string | null {
  return override.block === "no_profit" || override.block === "no_total" || override.block === "extras_exceed" ? override.reason : null;
}
