export interface ShopTargetData {
  id: string;
  branchId: string;
  year: number;
  month: number;
  targetAmount: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ShopTargetInput {
  year: number;
  month: number;
  targetAmount: string;
}

export interface AgentTargetData {
  id: string;
  branchId: string;
  userId: string;
  year: number;
  month: number;
  targetAmount: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AgentTargetInput {
  userId: string;
  year: number;
  month: number;
  targetAmount: string;
}

export interface AgentInfo {
  id: string;
  name: string;
  email: string;
  role: string;
}

export type TargetBalanceStatus = "balanced" | "over" | "under";

export interface MonthTargetSummary {
  year: number;
  month: number;
  monthName: string;
  shopTarget: string;
  totalAgentTargets: string;
  difference: string;
  status: TargetBalanceStatus;
}

export interface BulkShopTargetsInput {
  targets: ShopTargetInput[];
}

export interface BulkAgentTargetsInput {
  targets: AgentTargetInput[];
}

export interface TargetsOverview {
  branchId: string;
  shopTargets: ShopTargetData[];
  agentTargets: AgentTargetData[];
  agents: AgentInfo[];
  summary: MonthTargetSummary[];
}

// ─── Year view (redesign) ────────────────────────────────────────────────

/** Twelve whole-pound figures, January to December. */
export type MonthAmounts = number[];

export interface YearBusinessRow {
  months: MonthAmounts;
  actual: MonthAmounts;
}

export interface YearBranchRow {
  id: string;
  name: string;
  months: MonthAmounts;
  actual: MonthAmounts;
}

export interface YearAgentRow {
  userId: string;
  name: string;
  branchId: string;
  months: MonthAmounts;
  actual: MonthAmounts;
  /** True for a deactivated member who still carries a non-zero target this year. */
  inactive?: true;
}

export interface YearHomeworkerRow {
  userId: string;
  branchId: string;
  name: string;
  /** Effective target per month. */
  months: MonthAmounts;
  /** The owner's own figure per month; null where they never set one. */
  selfMonths: (number | null)[];
  /** 'admin' when any month of the year is currently overridden by an admin. */
  source: "self" | "admin";
  note: string | null;
  actual: MonthAmounts;
}

export interface YearCanEdit {
  business: boolean;
  shopBranchIds: string[];
  agentBranchIds: string[];
  homeworkers: boolean;
  /** A homeworker may set their own target (PUT /targets/mine). */
  mine: boolean;
}

export interface TargetsYear {
  year: number;
  /** Share of the year elapsed in Europe/London, 0..1 (past year 1, future year 0). */
  elapsed: number;
  /** London month 1-12 for the current year; 12 for a past year; 0 for a future year. */
  currentMonth: number;
  business: YearBusinessRow | null;
  branches: YearBranchRow[];
  agents: YearAgentRow[];
  homeworkers: YearHomeworkerRow[];
  canEdit: YearCanEdit;
}

export interface BranchRecord {
  id: string;
  name: string;
  branchType: "shop" | "homeworker";
  ownerUserId: string | null;
  ownerName: string | null;
  isActive: boolean;
}

export interface MemberRecord {
  branchId: string;
  userId: string;
  name: string;
  isActive: boolean;
  /** Invited, hasn't accepted yet (the membership is still inactive). */
  pending?: true;
}

export interface MonthAmountRow {
  month: number;
  amount: string;
}

export interface BranchMonthAmountRow extends MonthAmountRow {
  branchId: string;
}

/** An agent_target_table row as the year view and override logic need it. */
export interface AgentTargetRowData {
  branchId: string;
  userId: string;
  year: number;
  month: number;
  targetAmount: string;
  source: string;
  selfAmount: string | null;
  note: string | null;
  updatedBy: string | null;
  updatedAt: Date | null;
}

export interface AgentTargetRowWrite {
  branchId: string;
  userId: string;
  year: number;
  month: number;
  targetAmount: string;
  /** self / admin: a homeworker's own figure or an admin override. manual / auto: a shop agent's figure set by hand, or shared out automatically. */
  source: "self" | "admin" | "manual" | "auto";
  selfAmount: string | null;
  note: string | null;
  updatedBy: string | null;
}

/** Booking + upsell commission for one (branch, agent, London month). */
export interface ActualRow {
  branchId: string;
  userId: string;
  month: number;
  amount: number;
}

export interface ActualsFilter {
  branchIds?: string[];
  userId?: string;
  /** Ignored: only live bookings (never LOST) are counted by every caller. Kept so older callers still compile. */
  excludeLost?: boolean;
}

// ─── Writes ──────────────────────────────────────────────────────────────

export interface AllocationInput {
  year: number;
  business?: { months: MonthAmounts };
  shops?: { branchId: string; months: MonthAmounts }[];
  agents?: { branchId: string; userId: string; months: MonthAmounts }[];
}

export interface MonthsInput {
  year: number;
  months: MonthAmounts;
}

export interface OverrideInput extends MonthsInput {
  note?: string | null;
}

// ─── Targets grid (profit + bookings, stretch, homeworker bonus) ─────────

export type TargetMetric = "profit" | "bookings";
export type TargetRowKind = "shop" | "agent" | "homeworker";

/** Homeworker profit only: the admin override on top of the homeworker's own figure. */
export interface GridOverride {
  /** An admin override is in force and differs from the homeworker's own figure in at least one month. */
  isOverridden: boolean;
  /** Sum of the homeworker's own figure, or null when they have none (or it is all 0). */
  selfTotal: number | null;
  /** 12 whole numbers (null months read as 0), or null when they have no own figure. */
  selfMonths: number[] | null;
  /** The most recent override note (ties: lowest month), or null. */
  note: string | null;
}

export interface GridMetric {
  /** 12 whole numbers (index 0 = January), or null when every month is 0/unset. */
  target: number[] | null;
  /** Always 12 numbers; zeros where nothing happened (and for future years). Excludes LOST bookings. */
  actual: number[];
  stretchPercent: number | null;
  /** Present on homeworker rows, profit only. */
  override?: GridOverride;
  /** Shop agent rows, profit only: the months (1-12) whose figure was set by hand. */
  handSetMonths?: number[];
}

/** A row's own average profit per booking over the last 12 months (London), the basis of its bookings target. */
export interface BookingsAverage {
  /** Mean profit per booking; null when no bookings were counted or the mean is not above 0. */
  profitPerBooking: number | null;
  bookingsCounted: number;
  /** Total profit of the counted bookings (profitPerBooking x bookingsCounted). */
  profitTotal: number;
  /** London dates, both inclusive. */
  from: string;
  to: string;
}

/** Bookings: results are counted; the target is derived (never typed) from the profit target and the average. */
export interface GridBookingsMetric extends GridMetric {
  /** The year's profit target worked out as a whole and rounded up; null when there is no target. */
  yearTarget: number | null;
  average: BookingsAverage;
}

/** Someone who sells in a shop: an active member holding the agent role. */
export interface SellerRecord {
  branchId: string;
  userId: string;
  name: string;
  /** Invited, hasn't accepted yet. */
  pending?: true;
}

export interface GridRow {
  key: string;
  kind: TargetRowKind;
  branchId: string;
  branchName: string;
  userId: string | null;
  name: string;
  memberCount: number | null;
  profit: GridMetric;
  bookings: GridBookingsMetric;
  /** Shop rows: the people the shop target is shared between (name order). */
  sellers?: Array<{ userId: string; name: string; pending?: true }>;
  /** Agent and homeworker rows: invited, hasn't accepted yet. */
  pending?: true;
  /** Shop rows only: break-even profit for January to December; null when every month is 0 (not set). */
  breakEven?: number[] | null;
  bonus: { atTarget: number | null; atStretch: number | null } | null;
}

export interface TargetsGrid {
  year: number;
  currentYear: number;
  currentMonth: number;
  monthElapsedShare: number;
  rows: GridRow[];
}

export interface GridRowInput {
  year: number;
  /** Only profit can be saved; a bookings target is derived. */
  metric: "profit";
  kind: TargetRowKind;
  branchId: string;
  userId?: string;
  months: number[];
  stretchPercent: number;
  bonusAtTarget?: number | null;
  bonusAtStretch?: number | null;
  /** Homeworker + profit only (anything else is rejected). Omitted keeps existing notes; "" or null clears them. */
  note?: string | null;
  /** Shop rows only: break-even profit for January to December in whole pounds. Omitted = unchanged. */
  breakEven?: number[];
}

/** One stored break-even month of a shop. */
export interface BreakEvenRow {
  branchId: string;
  month: number;
  amount: number;
}

export type TargetHistoryKind = "business" | TargetRowKind;

export interface TargetHistoryItem {
  id: string;
  at: string;
  actorName: string;
  action: string;
  entityName: string | null;
  kind: TargetHistoryKind | null;
  metric: TargetMetric | null;
  year: number | null;
  total: number | null;
  /** A shop save: how many people it was shared between. */
  sharedBetween: number | null;
}

export interface ClearHandSetInput {
  year: number;
  branchId: string;
}

export interface TargetHistory {
  items: TargetHistoryItem[];
}

/** Profit and booking count of one (branch, agent) over the average window. */
export interface AverageBasisRow {
  branchId: string;
  userId: string;
  profit: number;
  bookings: number;
}

export interface TargetRowSettingRow {
  branchId: string;
  userId: string | null;
  metric: TargetMetric;
  stretchPercent: number;
}

export interface BonusSettingRow {
  branchId: string;
  bonusAtTarget: number | null;
  bonusAtStretch: number | null;
}

export interface RowSettingWrite {
  branchId: string;
  userId: string | null;
  year: number;
  metric: TargetMetric;
  stretchPercent: number;
  updatedBy: string | null;
}

export interface BonusSettingWrite {
  branchId: string;
  year: number;
  bonusAtTarget: number | null;
  bonusAtStretch: number | null;
  updatedBy: string | null;
}

export interface NameLookup {
  branches: Map<string, string>;
  users: Map<string, string>;
}
