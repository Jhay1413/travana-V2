import { notificationRepository } from "./notification.repository";
import { AppError } from "../../utils/error-handler";
import { realtimeService } from "../../realtime/realtime.service";
import type { Notification, InsertNotification } from "@shared/schema";

// Push a thin "go refetch" signal to the recipient's open streams. Must never
// fail the request that created the notification, so errors are logged only.
function publishCreated(notification: Pick<Notification, "id" | "userId" | "type">): void {
  try {
    realtimeService.publishToUser(notification.userId, {
      type: "notification.created",
      notificationId: notification.id,
      notificationType: notification.type,
    });
  } catch (err) {
    console.warn(`[notifications] realtime publish failed for ${notification.id}:`, err);
  }
}

export const notificationService = {
  /** Inserts a notification and pushes it to the recipient in real time. */
  async create(data: InsertNotification): Promise<Notification> {
    const notification = await notificationRepository.create(data);
    publishCreated(notification);
    return notification;
  },

  /** For creators that already inserted the row themselves (e.g. a repository insert). */
  publishCreated,

  async listByUserId(userId: string): Promise<Notification[]> {
    return await notificationRepository.findByUserId(userId);
  },

  async listUnreadByUserId(userId: string): Promise<Notification[]> {
    return await notificationRepository.findUnreadByUserId(userId);
  },

  async markRead(id: string): Promise<Notification> {
    const notification = await notificationRepository.markRead(id);
    if (!notification) {
      throw new AppError("Notification not found", 404);
    }
    return notification;
  },

  async markAllRead(userId: string): Promise<void> {
    await notificationRepository.markAllRead(userId);
  },

  async deleteNotification(id: string): Promise<void> {
    await notificationRepository.remove(id);
  },

  async clearAll(userId: string): Promise<void> {
    await notificationRepository.removeAllByUserId(userId);
  },
};
