/** Twelve whole-pound amounts, January first. */
export type MonthAmounts = number[];

export interface BusinessYear {
  months: MonthAmounts;
  actual: MonthAmounts;
}

export interface BranchYear {
  id: string;
  name: string;
  months: MonthAmounts;
  actual: MonthAmounts;
}

export interface AgentYear {
  userId: string;
  name: string;
  branchId: string;
  months: MonthAmounts;
  actual: MonthAmounts;
  inactive?: boolean;
}

export type HomeworkerSource = "self" | "admin";

export interface HomeworkerYear {
  userId: string;
  branchId: string;
  name: string;
  /** The target that counts (the admin override when there is one). */
  months: MonthAmounts;
  /** What the homeworker set for themselves; null for months they left empty. */
  selfMonths: Array<number | null>;
  source: HomeworkerSource;
  note: string | null;
  actual: MonthAmounts;
}

export interface TargetsCanEdit {
  business: boolean;
  shopBranchIds: string[];
  agentBranchIds: string[];
  homeworkers: boolean;
  /** True for a homeworker who owns their branch: they may set their own target. */
  mine: boolean;
}

export interface TargetsYear {
  year: number;
  /** Share of the year gone, 0 to 1. */
  elapsed: number;
  /** 1 to 12: the month that is "to date". Months before it are complete. */
  currentMonth: number;
  business: BusinessYear | null;
  branches: BranchYear[];
  agents: AgentYear[];
  homeworkers: HomeworkerYear[];
  canEdit: TargetsCanEdit;
}

export interface AllocationInput {
  year: number;
  business?: { months: MonthAmounts };
  shops?: Array<{ branchId: string; months: MonthAmounts }>;
  agents?: Array<{ branchId: string; userId: string; months: MonthAmounts }>;
}

export interface MonthsInput {
  year: number;
  months: MonthAmounts;
}

// ---- Targets page (grid) ----

export type TargetMetric = "profit" | "bookings";
export type GridRowKind = "shop" | "agent" | "homeworker";

/** Homeworker profit rows only: the admin override against the homeworker's own figure. */
export interface HomeworkerOverride {
  /** An admin override is in force and differs from their own figure. */
  isOverridden: boolean;
  /** Their own figure for the year; null when they have none. */
  selfTotal: number | null;
  selfMonths: number[] | null;
  note: string | null;
}

/** A row's own average profit per booking over the last 12 months: the basis of its bookings target. */
export interface BookingsAverage {
  /** Null when there were no bookings, or the mean is not above 0. */
  profitPerBooking: number | null;
  bookingsCounted: number;
  profitTotal: number;
  /** London dates, both inclusive. */
  from: string;
  to: string;
}

export interface MetricSeries {
  /** Twelve whole numbers, January first; null when no target is set. */
  target: number[] | null;
  actual: number[];
  stretchPercent: number | null;
  /** Present on homeworker rows, profit only. */
  override?: HomeworkerOverride;
  /** Shop agent rows, profit only: the months (1 to 12) whose figure was set by hand. */
  handSetMonths?: number[];
  /** Bookings only: the year's profit target worked out as a whole and rounded up (the months are each rounded up on their own). */
  yearTarget?: number | null;
  /** Bookings only (from the server). The Company row has none. */
  average?: BookingsAverage;
}

export interface GridBonus {
  atTarget: number | null;
  atStretch: number | null;
}

export interface GridRow {
  key: string;
  kind: GridRowKind;
  branchId: string;
  branchName: string;
  userId: string | null;
  name: string;
  memberCount: number | null;
  profit: MetricSeries;
  bookings: MetricSeries;
  bonus: GridBonus | null;
  /** Shop rows: the people the shop target is shared between (name order). */
  sellers?: Array<{ userId: string; name: string; pending?: boolean }>;
  /** Agent and homeworker rows: invited, hasn't accepted yet. */
  pending?: boolean;
  /** Shop rows, profit only: twelve whole pounds, January first; null when every month is 0. Absent on other rows. */
  breakEven?: number[] | null;
}

export interface TargetsGrid {
  year: number;
  currentYear: number;
  /** 1 to 12. */
  currentMonth: number;
  /** Share of the current month gone, 0 to 1. */
  monthElapsedShare: number;
  rows: GridRow[];
}

export interface SaveGridRowInput {
  year: number;
  /** Only profit is saved; a bookings target is worked out. */
  metric: "profit";
  kind: GridRowKind;
  branchId: string;
  userId?: string;
  months: number[];
  stretchPercent: number;
  bonusAtTarget?: number | null;
  bonusAtStretch?: number | null;
  /** Homeworker profit only: why the figure was changed (max 500). "" clears it. */
  note?: string | null;
  /** Shop rows on profit only: exactly twelve whole pounds, January first. Omitted = unchanged. */
  breakEven?: number[];
}

export type HistoryKind = "business" | GridRowKind;

export interface HistoryItem {
  id: string;
  at: string;
  actorName: string;
  action: string;
  entityName: string | null;
  kind: HistoryKind | null;
  metric: TargetMetric | null;
  year: number | null;
  total: number | null;
  /** A shop save: how many people it was shared between. */
  sharedBetween?: number | null;
}

export interface TargetsHistory {
  items: HistoryItem[];
}
