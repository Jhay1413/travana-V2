/**
 * The Balances API contract lives in shared/balances/balances.contract.ts (one definition for server and client).
 * This file re-exports it under the names the feature uses, and holds the client-only types.
 */
import type {
  BalanceDetail,
  BalanceDueChange,
  BalancePaymentLine,
  BalancesSummary,
  BalanceFilter,
  BookingPaymentsView,
  BulkRemindersResult,
  EditPaymentInput,
  MoveDueDateInput,
  MoveDueDateResult,
  RecordPaymentInput,
  ReminderSent,
  SendReminderResult,
} from "@shared/balances/balances.contract";

export type {
  BalanceDetail,
  BalancePage,
  BalanceRow,
  BalanceStatus,
  BalanceFilter,
  PaymentMethod,
  PaymentRowMethod,
  ReminderStage,
  SendOutcome,
} from "@shared/balances/balances.contract";

export type { IsellCheckAllResult } from "@shared/isell-check/isell-check.contract";

export type BalanceSummary = BalancesSummary;
export type BalancePayment = BalancePaymentLine;
export type DueChange = BalanceDueChange;
export type SentReminder = ReminderSent;
export type ReminderChannel = ReminderSent["channel"];
export type PaymentInput = RecordPaymentInput;
export type PaymentPatch = EditPaymentInput;
export type MoveDueInput = MoveDueDateInput;
export type MoveDueResult = MoveDueDateResult;
export type ReminderResult = SendReminderResult;
export type BulkResult = BulkRemindersResult;
export type BookingPayments = BookingPaymentsView;

/** What the list asks for (client-only: the query string is built from it). */
export interface BalanceListParams {
  filter: BalanceFilter;
  agentId: string | null;
  q: string;
  /** Effective due date range (YYYY-MM-DD), either end open. */
  dueFrom: string | null;
  dueTo: string | null;
  branchId?: string;
  page: number;
}

/** Re-checked so the detail type stays in step with the contract. */
export type BalanceDetailView = BalanceDetail;
