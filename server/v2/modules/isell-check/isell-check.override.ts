// The maths of "Update from iSell": what a booking's figures must become to equal the latest iSell check. Pure, whole pence.
// The whole booking equals iSell: extras are part of iSell's Total Cost, upsells sit on top of it, discount and service
// charge become zero, and the commission (package + line items, no upsells) equals iSell's Profit.

import type { IsellOverrideBlock, IsellOverrideView } from "@shared/isell-check/isell-check.contract";

export interface BookingMoneyParts {
  salesPence: number;
  discountPence: number;
  serviceChargePence: number;
  packageCommissionPence: number;
  /** Sum of the commissions on flights, accommodation, transfers and the other line items. */
  lineCommissionPence: number;
  /** Cost of the extras marked NOT included in the package. */
  extrasPence: number;
  /** Active upsells (sales price). */
  upsellsPence: number;
}

export interface CurrentFigures extends BookingMoneyParts {
  /** The balance due date in force (YYYY-MM-DD). */
  dueDate: string;
  travelDate: string;
  isLive: boolean;
}

export interface IsellFigures {
  totalCostPence: number | null;
  /** iSell's total from the receipts page (paid + balance), used when Total Cost was not read. */
  grossTotalPence: number | null;
  profitPence: number | null;
  paymentDueDate: string | null;
}

export const OVERRIDE_REASONS: Record<IsellOverrideBlock, string> = {
  no_check: "Press Check iSell now to read iSell's profit first.",
  no_profit: "Press Check iSell now to read iSell's profit first.",
  no_total: "iSell showed no total price for this booking. Press Check iSell now to read it again.",
  no_access: "Only someone who can edit this booking can update it from iSell.",
  not_live: "Only a live booking can be updated from iSell.",
  extras_exceed: "This booking's extras add up to more than iSell shows. Check the extras and their commissions, then try again.",
  matches: "Travana already matches iSell.",
};

export const totalExUpsellsPence = (p: BookingMoneyParts): number => p.salesPence - p.discountPence + p.serviceChargePence + p.extrasPence;
export const commissionPence = (p: BookingMoneyParts): number => p.packageCommissionPence + p.lineCommissionPence;

export interface OverridePlan {
  kind: "plan";
  /** What to write on the booking (discount and service charge are written as zero). */
  salesPence: number;
  packageCommissionPence: number;
  totalPence: number;
  commissionPence: number;
  /** The due date override to set; null = leave ours. */
  newDueDate: string | null;
  dueDateNote: string | null;
  /** At least one of total, commission or due date differs. */
  changed: boolean;
}

export type OverrideOutcome = OverridePlan | { kind: "blocked"; block: "no_profit" | "no_total" | "extras_exceed" };

export function planOverride(isell: IsellFigures, current: CurrentFigures): OverrideOutcome {
  if (isell.profitPence === null) return { kind: "blocked", block: "no_profit" };
  const totalPence = isell.totalCostPence ?? isell.grossTotalPence;
  if (totalPence === null || totalPence <= 0) return { kind: "blocked", block: "no_total" };
  const salesPence = totalPence - current.extrasPence;
  const packageCommissionPence = isell.profitPence - current.lineCommissionPence;
  // A negative package commission is only right when iSell itself shows a loss.
  if (salesPence < 0 || (packageCommissionPence < 0 && isell.profitPence >= 0)) return { kind: "blocked", block: "extras_exceed" };

  const due = isell.paymentDueDate;
  let newDueDate: string | null = null;
  let dueDateNote: string | null = null;
  if (due !== null && due !== current.dueDate) {
    // A past date, or one close to travel, is taken (iSell is the truth); one after the travel date is not a due date.
    if (due > current.travelDate) dueDateNote = "iSell's balance due date is after the travel date, so the due date was not changed.";
    else newDueDate = due;
  }
  return {
    kind: "plan",
    salesPence,
    packageCommissionPence,
    totalPence,
    commissionPence: isell.profitPence,
    newDueDate,
    dueDateNote,
    changed: totalPence !== totalExUpsellsPence(current) || isell.profitPence !== commissionPence(current) || newDueDate !== null,
  };
}

const blocked = (block: IsellOverrideBlock): IsellOverrideView => ({
  available: false,
  checkId: null,
  before: null,
  after: null,
  dueDateNote: null,
  block,
  reason: OVERRIDE_REASONS[block],
});

/** What the booking panel is told about "Update from iSell". `latest` is the booking's newest check. */
export function overrideViewOf(latest: (IsellFigures & { id: string }) | null, current: CurrentFigures, canEdit: boolean): IsellOverrideView {
  if (!canEdit) return blocked("no_access");
  if (!current.isLive) return blocked("not_live");
  if (!latest) return blocked("no_check");
  const plan = planOverride(latest, current);
  if (plan.kind === "blocked") return blocked(plan.block);
  if (!plan.changed) return blocked("matches");
  return {
    available: true,
    checkId: latest.id,
    before: {
      totalPence: totalExUpsellsPence(current),
      commissionPence: commissionPence(current),
      dueDate: current.dueDate,
      discountPence: current.discountPence,
      serviceChargePence: current.serviceChargePence,
    },
    after: { totalPence: plan.totalPence, commissionPence: plan.commissionPence, dueDate: plan.newDueDate ?? current.dueDate },
    dueDateNote: plan.dueDateNote,
    block: null,
    reason: null,
  };
}
