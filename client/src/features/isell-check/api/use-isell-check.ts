import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { isellCheckApi } from "./isell-check.api";
import { ISELL_WAIT_POLL_MS, isWaitingForIsell, withManualRequest } from "../lib/isell-panel";
import type { BookingIsellChecksView, GrokRoutineInput, IsellCheckRequestResult, IsellLoginInput } from "../types";

export const isellCheckKeys = {
  all: ["isell-check"] as const,
  tokens: () => [...isellCheckKeys.all, "tokens"] as const,
  routine: () => [...isellCheckKeys.all, "routine"] as const,
  settings: () => [...isellCheckKeys.all, "settings"] as const,
  credentials: () => [...isellCheckKeys.all, "credentials"] as const,
  booking: (bookingId: string) => [...isellCheckKeys.all, "booking", bookingId] as const,
};

/** How iSell is read for the agency (own Grok Bot, Travana's platform bot, or off): the owner's read-only card. */
export function useIsellSettings(enabled: boolean) {
  return useQuery({ queryKey: isellCheckKeys.settings(), queryFn: isellCheckApi.settings, enabled });
}

/** The agency's own iSell login state (write-only: never the username or password, only a hint and the connection state). */
export function useIsellCredentials(enabled: boolean) {
  return useQuery({ queryKey: isellCheckKeys.credentials(), queryFn: isellCheckApi.credentials, enabled });
}

/** Every login change also changes what the settings card and the booking panels say, so all iSell queries are re-read. */
function useRefreshIsell() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: isellCheckKeys.all });
}

export function useSaveIsellCredentials() {
  const refresh = useRefreshIsell();
  return useMutation({ mutationFn: (input: IsellLoginInput) => isellCheckApi.saveCredentials(input), onSuccess: refresh });
}

export function useRemoveIsellCredentials() {
  const refresh = useRefreshIsell();
  return useMutation({ mutationFn: () => isellCheckApi.removeCredentials(), onSuccess: refresh });
}

/** Test login: success or failure both change the saved status, so it is re-read either way. */
export function useTestIsellLogin() {
  const refresh = useRefreshIsell();
  return useMutation({ mutationFn: () => isellCheckApi.testLogin(), onSettled: refresh });
}

/** `enabled` keeps the owner-only calls off for everyone else. */
export function useIntegrationTokens(enabled: boolean) {
  return useQuery({ queryKey: isellCheckKeys.tokens(), queryFn: isellCheckApi.tokens, enabled });
}

export function useCreateIntegrationToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => isellCheckApi.createToken(name),
    onSuccess: () => qc.invalidateQueries({ queryKey: isellCheckKeys.tokens() }),
  });
}

export function useRevokeIntegrationToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => isellCheckApi.revokeToken(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: isellCheckKeys.tokens() }),
  });
}

export function useGrokRoutine(enabled: boolean) {
  return useQuery({ queryKey: isellCheckKeys.routine(), queryFn: isellCheckApi.routine, enabled });
}

export function useSaveGrokRoutine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: GrokRoutineInput) => isellCheckApi.saveRoutine(input),
    onSuccess: (saved) => qc.setQueryData(isellCheckKeys.routine(), saved),
  });
}

export function useTestGrokRoutine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => isellCheckApi.testRoutine(),
    // The test records last status / error on the routine.
    onSettled: () => qc.invalidateQueries({ queryKey: isellCheckKeys.routine() }),
  });
}

/**
 * After a successful "Check iSell now": put the new request into the booking's cached checks straight away (so the button
 * says "Requested N min ago" at once), then re-read them from the server. Same key as the panel's GET.
 */
export function recordManualRequest(qc: QueryClient, bookingId: string, result: IsellCheckRequestResult): Promise<void> {
  qc.setQueryData<BookingIsellChecksView>(isellCheckKeys.booking(bookingId), (old) => (old ? withManualRequest(old, result) : old));
  return qc.invalidateQueries({ queryKey: isellCheckKeys.booking(bookingId) });
}

/** "Check iSell now": on success the booking's checks are re-read (it now shows the waiting request). Shares the panel's key. */
export function useRequestIsellCheck(bookingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => isellCheckApi.requestCheck(bookingId),
    onSuccess: (result) => recordManualRequest(qc, bookingId, result),
    // A refusal (set-up, 10 minutes) also changes what the button should say.
    onError: () => qc.invalidateQueries({ queryKey: isellCheckKeys.booking(bookingId) }),
  });
}

/**
 * "Update from iSell": writes iSell's price, commission and due date onto the booking, then re-reads the booking, its
 * costings and payments, the balances screens and the pipeline. A refusal also re-reads the checks (the figures moved on).
 */
export function useApplyIsellOverride(bookingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (checkId: string) => isellCheckApi.applyOverride(bookingId, checkId),
    onSuccess: (result) => {
      qc.setQueryData<BookingIsellChecksView>(isellCheckKeys.booking(bookingId), result);
      refreshBookingMoney(qc);
    },
    onError: () => qc.invalidateQueries({ queryKey: isellCheckKeys.booking(bookingId) }),
  });
}

/** The iSell panel of one booking. A 403/404 (no access) simply leaves the panel out. */
export function useBookingIsellChecks(bookingId: string | undefined) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: isellCheckKeys.booking(bookingId ?? ""),
    queryFn: () => isellCheckApi.bookingChecks(bookingId as string),
    enabled: !!bookingId,
    retry: false,
    staleTime: 30_000,
    // While "Check iSell now" (or a scheduled check) waits for the reader, ask every few seconds so the answer shows by itself.
    refetchInterval: (q) => (isWaitingForIsell(q.state.data?.requests) ? ISELL_WAIT_POLL_MS : false),
  });

  // A new check can add or link payments: refresh every screen that shows the booking's money once one arrives.
  const latestId = query.data?.latest?.id ?? null;
  const seen = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (seen.current === undefined) {
      seen.current = latestId;
      return;
    }
    if (latestId !== seen.current) {
      seen.current = latestId;
      refreshBookingMoney(qc);
    }
  }, [latestId, qc]);

  return query;
}

/** Payments, balances, the pipeline and the booking itself read money that an iSell check or override may have changed. */
export function refreshBookingMoney(qc: QueryClient): void {
  for (const key of [["balances"], ["bookings"], ["booking"], ["departures"], ["daily-brief"], ["transactions"], ["dashboard"], ["referrals"], ["organization-overview"], ["branch-overview"]]) {
    void qc.invalidateQueries({ queryKey: key });
  }
}
