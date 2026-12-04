import { describe, it, expect, vi } from "vitest";
import type { QueryClient } from "@tanstack/react-query";
import { emitRealtime, REALTIME_STREAM_OPEN } from "@/lib/realtime-bus";
import { notificationKeys } from "./use-notification-queries";
import { subscribeNotificationsRealtime } from "./use-notifications-realtime";

function fakeClient() {
  const invalidateQueries = vi.fn().mockResolvedValue(undefined);
  return { qc: { invalidateQueries } as unknown as QueryClient, invalidateQueries };
}

describe("subscribeNotificationsRealtime", () => {
  it("invalidates the notification queries on notification.created", () => {
    const { qc, invalidateQueries } = fakeClient();
    const off = subscribeNotificationsRealtime(qc);
    emitRealtime("notification.created", { type: "notification.created", notificationId: "n-1" });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: notificationKeys.all });
    off();
  });

  it("also catches up when the stream (re)opens", () => {
    const { qc, invalidateQueries } = fakeClient();
    const off = subscribeNotificationsRealtime(qc);
    emitRealtime(REALTIME_STREAM_OPEN);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: notificationKeys.all });
    off();
  });

  it("stops reacting after unsubscribe", () => {
    const { qc, invalidateQueries } = fakeClient();
    subscribeNotificationsRealtime(qc)();
    emitRealtime("notification.created", {});
    expect(invalidateQueries).not.toHaveBeenCalled();
  });
});
