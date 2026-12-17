import { useCallback, useState } from "react";
import { requestErrorMessage } from "@/lib/request-error";
import { useSendBulkReminders, useSendReminder } from "../api/use-balances";
import type { NoticeModel } from "../components/notice";
import { bulkResultView, reminderOutcomeView } from "../lib/labels";
import type { BalanceRow, ReminderStage } from "../types";

export interface BalanceActions {
  notice: NoticeModel | null;
  setNotice: (notice: NoticeModel | null) => void;
  /** The booking whose reminder is on its way. */
  sendingId: string | null;
  bulkSending: boolean;
  sendReminder: (row: Pick<BalanceRow, "bookingId" | "clientName">, stage: ReminderStage) => void;
  sendBulk: (expectedCount: number) => void;
}

/** The reminder presses (one booking, or every overdue client) and the status bar they write to. */
export function useBalanceActions(branchId?: string): BalanceActions {
  const [notice, setNotice] = useState<NoticeModel | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const reminder = useSendReminder();
  const bulk = useSendBulkReminders();

  const sendReminder = useCallback(
    (row: Pick<BalanceRow, "bookingId" | "clientName">, stage: ReminderStage) => {
      setSendingId(row.bookingId);
      setNotice(null);
      reminder.mutate(
        { bookingId: row.bookingId, stage },
        {
          onSuccess: (r) => setNotice(reminderOutcomeView(r.outcome, stage, row.clientName, r.detail.stillToPayPence)),
          onError: (err) => setNotice({ tone: "error", text: requestErrorMessage(err, "The reminder couldn't be sent. Please try again.") }),
          onSettled: () => setSendingId(null),
        },
      );
    },
    [reminder],
  );

  const sendBulk = useCallback(
    (expectedCount: number) => {
      setNotice(null);
      bulk.mutate(
        { expectedCount, branchId },
        {
          onSuccess: (result) => {
            const view = bulkResultView(result);
            const lines = [view.sentText ? view.notSentText : "", view.remainingText].filter(Boolean);
            setNotice({
              tone: view.remainingText && view.tone === "success" ? "warning" : view.tone,
              text: view.sentText || view.notSentText || "No reminders were sent.",
              more: lines.length > 0 ? lines : undefined,
            });
          },
          onError: (err) => setNotice({ tone: "error", text: requestErrorMessage(err, "The reminders couldn't be sent. Please try again.") }),
        },
      );
    },
    [bulk, branchId],
  );

  return { notice, setNotice, sendingId, bulkSending: bulk.isPending, sendReminder, sendBulk };
}
