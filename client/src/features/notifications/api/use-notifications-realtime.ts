import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { REALTIME_STREAM_OPEN, subscribeRealtime } from "@/lib/realtime-bus";
import { notificationKeys } from "./use-notification-queries";

/**
 * Wires the app's shared SSE stream to the notification queries. Returns the
 * unsubscribe function. A `notification.created` push (sent by the server to the
 * recipient only) and every (re)connect invalidate the whole notifications tree,
 * so the panel and the toast, which both read these queries, update without a refocus.
 */
export function subscribeNotificationsRealtime(qc: QueryClient): () => void {
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: notificationKeys.all });
  };
  const offCreated = subscribeRealtime("notification.created", invalidate);
  const offOpen = subscribeRealtime(REALTIME_STREAM_OPEN, invalidate);
  return () => {
    offCreated();
    offOpen();
  };
}

/** Mount once, app-wide (AppLayout). Opens no connection of its own: it listens on lib/realtime-bus. */
export function useNotificationsRealtime(): void {
  const qc = useQueryClient();
  useEffect(() => subscribeNotificationsRealtime(qc), [qc]);
}
