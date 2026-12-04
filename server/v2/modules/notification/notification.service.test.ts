import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./notification.repository", () => ({
  notificationRepository: {
    findByUserId: vi.fn(),
    findUnreadByUserId: vi.fn(),
    removeAllByUserId: vi.fn(),
    create: vi.fn(),
  },
}));

import { notificationService } from "./notification.service";
import { notificationRepository } from "./notification.repository";
import { realtimeService } from "../../realtime/realtime.service";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(notificationRepository.findByUserId).mockResolvedValue([]);
  vi.mocked(notificationRepository.findUnreadByUserId).mockResolvedValue([]);
});

describe("notificationService.clearAll", () => {
  it("deletes all notifications scoped to the given user", async () => {
    await notificationService.clearAll("clear-all-user-1");

    expect(notificationRepository.removeAllByUserId).toHaveBeenCalledWith("clear-all-user-1");
    expect(notificationRepository.removeAllByUserId).toHaveBeenCalledTimes(1);
  });
});

describe("notificationService.create", () => {
  const row = { id: "n-1", userId: "user-b", type: "task_assigned", title: "t", message: "secret text", link: null, read: false, createdAt: new Date() };
  const input = { userId: "user-b", type: "task_assigned", title: "t", message: "secret text", link: null, read: false };

  it("inserts, then publishes a minimal notification.created event to the recipient only", async () => {
    vi.mocked(notificationRepository.create).mockResolvedValue(row);
    const spy = vi.spyOn(realtimeService, "publishToUser").mockImplementation(() => {});

    const result = await notificationService.create(input);

    expect(result).toBe(row);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("user-b", { type: "notification.created", notificationId: "n-1", notificationType: "task_assigned" });
    expect(JSON.stringify(spy.mock.calls[0][1])).not.toContain("secret text");
    spy.mockRestore();
  });

  it("swallows a publish failure and still returns the created row", async () => {
    vi.mocked(notificationRepository.create).mockResolvedValue(row);
    const spy = vi.spyOn(realtimeService, "publishToUser").mockImplementation(() => {
      throw new Error("bus down");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(notificationService.create(input)).resolves.toBe(row);
    expect(warn).toHaveBeenCalled();
    spy.mockRestore();
    warn.mockRestore();
  });

  it("does not publish when the insert fails", async () => {
    vi.mocked(notificationRepository.create).mockRejectedValue(new Error("db"));
    const spy = vi.spyOn(realtimeService, "publishToUser").mockImplementation(() => {});
    await expect(notificationService.create(input)).rejects.toThrow("db");
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
