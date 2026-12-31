import { BALANCE_LIMITS } from "@shared/balances/balances.contract";
import axiosClient from "@/api/client/axios-client";
import { BALANCES_ENDPOINTS } from "@/api/endpoints";
import type {
  BalanceDetail,
  BalanceListParams,
  BalancePage,
  BalanceSummary,
  BookingPayments,
  BulkResult,
  MoveDueInput,
  MoveDueResult,
  PaymentInput,
  PaymentPatch,
  ReminderResult,
  ReminderStage,
  IsellCheckAllResult,
} from "../types";

export const PAGE_SIZE = BALANCE_LIMITS.pageSize;

/** The query string of GET /balances: empty values are left out. */
export function listQueryParams(p: BalanceListParams): Record<string, string | number> {
  const q = p.q.trim();
  return {
    filter: p.filter,
    page: p.page,
    pageSize: PAGE_SIZE,
    ...(p.agentId ? { agentId: p.agentId } : {}),
    ...(q ? { q } : {}),
    ...(p.dueFrom ? { dueFrom: p.dueFrom } : {}),
    ...(p.dueTo ? { dueTo: p.dueTo } : {}),
    ...(p.branchId ? { branchId: p.branchId } : {}),
  };
}

// The axios response interceptor already unwraps the `{ success, data }` envelope.
export const balancesApi = {
  summary: async (branchId?: string): Promise<BalanceSummary> => {
    const { data } = await axiosClient.get<BalanceSummary>(BALANCES_ENDPOINTS.summary, { params: branchId ? { branchId } : {} });
    return data;
  },
  list: async (params: BalanceListParams): Promise<BalancePage> => {
    const { data } = await axiosClient.get<BalancePage>(BALANCES_ENDPOINTS.list, { params: listQueryParams(params) });
    return data;
  },
  detail: async (bookingId: string): Promise<BalanceDetail> => {
    const { data } = await axiosClient.get<BalanceDetail>(BALANCES_ENDPOINTS.detail(bookingId));
    return data;
  },
  recordPayment: async (bookingId: string, input: PaymentInput): Promise<BalanceDetail> => {
    const { data } = await axiosClient.post<BalanceDetail>(BALANCES_ENDPOINTS.payments(bookingId), input);
    return data;
  },
  editPayment: async (bookingId: string, paymentId: string, patch: PaymentPatch): Promise<BalanceDetail> => {
    const { data } = await axiosClient.patch<BalanceDetail>(BALANCES_ENDPOINTS.payment(bookingId, paymentId), patch);
    return data;
  },
  deletePayment: async (bookingId: string, paymentId: string): Promise<BalanceDetail> => {
    const { data } = await axiosClient.delete<BalanceDetail>(BALANCES_ENDPOINTS.payment(bookingId, paymentId));
    return data;
  },
  moveDueDate: async (bookingId: string, input: MoveDueInput): Promise<MoveDueResult> => {
    const { data } = await axiosClient.put<MoveDueResult>(BALANCES_ENDPOINTS.dueDate(bookingId), input);
    return data;
  },
  sendReminder: async (bookingId: string, stage: ReminderStage): Promise<ReminderResult> => {
    const { data } = await axiosClient.post<ReminderResult>(BALANCES_ENDPOINTS.reminders(bookingId), { stage });
    return data;
  },
  sendBulk: async (expectedCount: number, branchId?: string): Promise<BulkResult> => {
    const { data } = await axiosClient.post<BulkResult>(BALANCES_ENDPOINTS.remindersBulk, { expectedCount, ...(branchId ? { branchId } : {}) });
    return data;
  },
  isellCheckAllPreview: async (): Promise<IsellCheckAllResult> => {
    const { data } = await axiosClient.get<IsellCheckAllResult>(BALANCES_ENDPOINTS.isellCheckAll);
    return data;
  },
  isellCheckAll: async (): Promise<IsellCheckAllResult> => {
    const { data } = await axiosClient.post<IsellCheckAllResult>(BALANCES_ENDPOINTS.isellCheckAll);
    return data;
  },
  undoLegacyPaid: async (bookingId: string): Promise<BalanceDetail> => {
    const { data } = await axiosClient.delete<BalanceDetail>(BALANCES_ENDPOINTS.legacyPaid(bookingId));
    return data;
  },
  bookingPayments: async (bookingId: string): Promise<BookingPayments> => {
    const { data } = await axiosClient.get<BookingPayments>(BALANCES_ENDPOINTS.bookingPayments(bookingId));
    return data;
  },
};
