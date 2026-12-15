import { vi } from "vitest";

// Unit tests never write the activity log: services call it fire-and-forget, and without this every service test
// that runs a real hook would try to reach a database. Tests of the log itself mock the repository again in the file.
vi.mock("../modules/activity-log/activity-log.repository", () => ({
  activityLogRepository: {
    insert: vi.fn().mockResolvedValue(undefined),
    insertMany: vi.fn().mockResolvedValue(undefined),
    list: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    distinctActors: vi.fn().mockResolvedValue([]),
    distinctEntityTypes: vi.fn().mockResolvedValue([]),
    deleteOlderThan: vi.fn().mockResolvedValue(0),
    findUserName: vi.fn().mockResolvedValue(null),
    findUserOrgIds: vi.fn().mockResolvedValue([]),
    findUserIdByEmail: vi.fn().mockResolvedValue(null),
  },
}));
