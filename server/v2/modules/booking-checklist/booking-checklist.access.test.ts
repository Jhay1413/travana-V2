import { describe, it, expect, vi, beforeEach } from "vitest";

// The REAL booking-access rules run here; only the repository answers are scripted.
vi.mock("../booking/booking.repository", () => ({
  bookingRepository: { bookingInScope: vi.fn(), bookingInScopeForWrite: vi.fn() },
}));

import { bookingRepository } from "../booking/booking.repository";
import { assertCanEditChecklist, canEditChecklist } from "./booking-checklist.access";
import type { Scope } from "../../utils/scope";

const base: Scope = {
  orgId: "o1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false,
};
const as = (orgRole: Scope["orgRole"], over: Partial<Scope> = {}): Scope => ({ ...base, orgRole, orgRoles: [orgRole], ...over });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(bookingRepository.bookingInScopeForWrite).mockResolvedValue(true);
  vi.mocked(bookingRepository.bookingInScope).mockResolvedValue(true);
});

describe("assertCanEditChecklist", () => {
  it("social_media_manager is read-only: 403 before the booking is even looked up", async () => {
    await expect(assertCanEditChecklist(as("social_media_manager"), "b1")).rejects.toMatchObject({ statusCode: 403 });
    expect(bookingRepository.bookingInScopeForWrite).not.toHaveBeenCalled();
  });

  it.each(["agent", "homeworker", "branch_manager", "org_admin"] as const)("%s may edit a booking inside their write scope", async (role) => {
    await expect(assertCanEditChecklist(as(role), "b1")).resolves.toBeUndefined();
    expect(bookingRepository.bookingInScopeForWrite).toHaveBeenCalledWith("b1", expect.objectContaining({ orgRole: role, orgId: "o1" }));
  });

  it("another shop's booking in the same organisation: 403", async () => {
    vi.mocked(bookingRepository.bookingInScopeForWrite).mockResolvedValue(false);
    vi.mocked(bookingRepository.bookingInScope).mockResolvedValue(true);
    await expect(assertCanEditChecklist(as("branch_manager", { branchId: "other-shop" }), "b1")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("another organisation's booking (or a homeworker's, or a missing id): 404", async () => {
    vi.mocked(bookingRepository.bookingInScopeForWrite).mockResolvedValue(false);
    vi.mocked(bookingRepository.bookingInScope).mockResolvedValue(false);
    await expect(assertCanEditChecklist(as("agent", { orgId: "other-org" }), "b1")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("a homeworker outside their own deals is refused", async () => {
    vi.mocked(bookingRepository.bookingInScopeForWrite).mockResolvedValue(false);
    vi.mocked(bookingRepository.bookingInScope).mockResolvedValue(false);
    await expect(assertCanEditChecklist(as("homeworker"), "b9")).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("canEditChecklist (the canEdit flag)", () => {
  it("is false for social_media_manager and true for an agent in scope", async () => {
    expect(await canEditChecklist(as("social_media_manager"), "b1")).toBe(false);
    expect(await canEditChecklist(as("agent"), "b1")).toBe(true);
  });

  it("is false (not an error) for another shop's booking, and for one that is not visible at all", async () => {
    vi.mocked(bookingRepository.bookingInScopeForWrite).mockResolvedValue(false);
    expect(await canEditChecklist(as("branch_manager"), "b1")).toBe(false);
    vi.mocked(bookingRepository.bookingInScope).mockResolvedValue(false);
    expect(await canEditChecklist(as("branch_manager"), "b1")).toBe(false);
  });

  it("an unexpected failure is not hidden", async () => {
    vi.mocked(bookingRepository.bookingInScopeForWrite).mockRejectedValue(new Error("db down"));
    await expect(canEditChecklist(as("agent"), "b1")).rejects.toThrow("db down");
  });
});
