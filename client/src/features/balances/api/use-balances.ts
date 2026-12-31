import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { BOOKING_CHECKLISTS_KEY } from "@/lib/booking-checklist-key";
import { dailyBriefKeys } from "@/features/daily-brief";
import { departuresKeys } from "@/features/departures";
import { forwardsKeys } from "@/features/forwards";
import { organizationOverviewKeys } from "@/features/organization";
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
import { balancesApi } from "./balances.api";

export const balancesKeys = {
  all: ["balances"] as const,
  summaries: () => [...balancesKeys.all, "summary"] as const,
  summary: (branchId?: string) => [...balancesKeys.summaries(), branchId ?? null] as const,
  lists: () => [...balancesKeys.all, "list"] as const,
  list: (p: BalanceListParams) =>
    [...balancesKeys.lists(), { filter: p.filter, agentId: p.agentId, q: p.q.trim(), dueFrom: p.dueFrom, dueTo: p.dueTo, branchId: p.branchId ?? null, page: p.page }] as const,
  details: () => [...balancesKeys.all, "detail"] as const,
  detail: (bookingId: string) => [...balancesKeys.details(), bookingId] as const,
  bookingPayments: (bookingId: string) => [...balancesKeys.all, "booking-payments", bookingId] as const,
  isellCheckAllPreview: () => [...balancesKeys.all, "isell-check-all-preview"] as const,
};

export function useBalanceSummary(branchId?: string) {
  return useQuery<BalanceSummary>({
    queryKey: balancesKeys.summary(branchId),
    queryFn: () => balancesApi.summary(branchId),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** One page of the list. The previous page stays on screen while the next one loads. */
export function useBalancesList(params: BalanceListParams) {
  return useQuery<BalancePage>({
    queryKey: balancesKeys.list(params),
    queryFn: () => balancesApi.list(params),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

/** The drawer's booking. Idle until one is opened. */
export function useBalanceDetail(bookingId: string | null) {
  return useQuery<BalanceDetail>({
    queryKey: balancesKeys.detail(bookingId ?? ""),
    queryFn: () => balancesApi.detail(bookingId ?? ""),
    enabled: bookingId !== null,
    retry: false,
  });
}

/** Read-only payments for the booking page. */
export function useBookingPayments(bookingId: string) {
  return useQuery<BookingPayments>({
    queryKey: balancesKeys.bookingPayments(bookingId),
    queryFn: () => balancesApi.bookingPayments(bookingId),
    enabled: bookingId !== "",
    retry: false,
  });
}

/** After any money or reminder change: this page, and every other screen that reads the paid state or the due date. */
function refreshEverywhere(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: balancesKeys.all });
  void queryClient.invalidateQueries({ queryKey: departuresKeys.all });
  void queryClient.invalidateQueries({ queryKey: forwardsKeys.all });
  void queryClient.invalidateQueries({ queryKey: dailyBriefKeys.all });
  void queryClient.invalidateQueries({ queryKey: BOOKING_CHECKLISTS_KEY });
  void queryClient.invalidateQueries({ queryKey: organizationOverviewKeys.all });
}

function useDetailMutation<V>(run: (vars: V) => Promise<BalanceDetail>) {
  const queryClient = useQueryClient();
  return useMutation<BalanceDetail, unknown, V>({
    mutationFn: run,
    onSuccess: (detail) => {
      queryClient.setQueryData(balancesKeys.detail(detail.bookingId), detail);
      refreshEverywhere(queryClient);
    },
  });
}

export function useRecordPayment() {
  return useDetailMutation<{ bookingId: string; input: PaymentInput }>(({ bookingId, input }) => balancesApi.recordPayment(bookingId, input));
}

export function useEditPayment() {
  return useDetailMutation<{ bookingId: string; paymentId: string; patch: PaymentPatch }>(({ bookingId, paymentId, patch }) =>
    balancesApi.editPayment(bookingId, paymentId, patch),
  );
}

export function useDeletePayment() {
  return useDetailMutation<{ bookingId: string; paymentId: string }>(({ bookingId, paymentId }) => balancesApi.deletePayment(bookingId, paymentId));
}

export function useUndoLegacyPaid() {
  return useDetailMutation<{ bookingId: string }>(({ bookingId }) => balancesApi.undoLegacyPaid(bookingId));
}

export function useMoveDueDate() {
  const queryClient = useQueryClient();
  return useMutation<MoveDueResult, unknown, { bookingId: string; input: MoveDueInput }>({
    mutationFn: ({ bookingId, input }) => balancesApi.moveDueDate(bookingId, input),
    onSuccess: (result) => {
      queryClient.setQueryData(balancesKeys.detail(result.detail.bookingId), result.detail);
      refreshEverywhere(queryClient);
    },
  });
}

export function useSendReminder() {
  const queryClient = useQueryClient();
  return useMutation<ReminderResult, unknown, { bookingId: string; stage: ReminderStage }>({
    mutationFn: ({ bookingId, stage }) => balancesApi.sendReminder(bookingId, stage),
    onSuccess: (result) => {
      queryClient.setQueryData(balancesKeys.detail(result.detail.bookingId), result.detail);
      refreshEverywhere(queryClient);
    },
    // A refused press usually means the screen was stale (another person sent that stage): read it again.
    onError: () => void queryClient.invalidateQueries({ queryKey: balancesKeys.all }),
  });
}

export function useSendBulkReminders() {
  const queryClient = useQueryClient();
  return useMutation<BulkResult, unknown, { expectedCount: number; branchId?: string }>({
    mutationFn: ({ expectedCount, branchId }) => balancesApi.sendBulk(expectedCount, branchId),
    // Refresh even when the server refused (a changed count), so the next press shows the real number.
    onSettled: () => refreshEverywhere(queryClient),
  });
}

/** The counts behind "Check unpaid in iSell". Read fresh each time the confirm dialog opens; nothing is queued. */
export function useIsellCheckAllPreview(enabled: boolean) {
  return useQuery<IsellCheckAllResult>({
    queryKey: balancesKeys.isellCheckAllPreview(),
    queryFn: () => balancesApi.isellCheckAllPreview(),
    enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
}

/** Queues every unpaid booking for the iSell reader, then re-reads Balances (results arrive on the bookings as they come in). */
export function useIsellCheckAll() {
  const queryClient = useQueryClient();
  return useMutation<IsellCheckAllResult, unknown, void>({
    mutationFn: () => balancesApi.isellCheckAll(),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: balancesKeys.all }),
  });
}
