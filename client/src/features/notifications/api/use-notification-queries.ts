import { useQuery } from "@tanstack/react-query";
import { notificationApi } from "./notification.api";
import type { Notification } from "../types";

// Safety net behind the SSE push (use-notifications-realtime.ts): a dropped stream still catches up.
const NOTIFICATION_POLL_MS = 60_000;

export const notificationKeys = {
  all: ["notifications"] as const,
  byUser: (userId: string) => [...notificationKeys.all, userId] as const,
  unread: (userId: string) => [...notificationKeys.all, "unread", userId] as const,
};

export function useNotifications(userId: string) {
  return useQuery<Notification[]>({
    queryKey: notificationKeys.byUser(userId),
    queryFn: () => notificationApi.getAll(),
    enabled: !!userId,
    refetchOnWindowFocus: true,
    refetchInterval: NOTIFICATION_POLL_MS,
  });
}

export function useUnreadNotifications(userId: string) {
  return useQuery<Notification[]>({
    queryKey: notificationKeys.unread(userId),
    queryFn: () => notificationApi.getUnread(),
    enabled: !!userId,
    refetchOnWindowFocus: true,
    refetchInterval: NOTIFICATION_POLL_MS,
  });
}
