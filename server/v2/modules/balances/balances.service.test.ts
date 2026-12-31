import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./balances.repository", () => ({
  balancesRepository: {
    withTransaction: vi.fn(async (fn: () => Promise<unknown>) => fn()),
    lockState: vi.fn(),
    findCore: vi.fn(),
    findCoreReadable: vi.fn(),
    findUserName: vi.fn(),
    findPayment: vi.fn(),
    insertPayment: vi.fn(),
    updatePayment: vi.fn(),
    softDeletePayment: vi.fn(),
    listPayments: vi.fn(),
    latestPayments: vi.fn(),
    listDueChanges: vi.fn(),
    setDueOverride: vi.fn(),
    insertDueChange: vi.fn(),
    clearLegacyPaid: vi.fn(),
    summary: vi.fn(),
    collectedBetween: vi.fn(),
    listAgents: vi.fn(),
    listPage: vi.fn(),
  },
}));
vi.mock("./balance-reminders.repository", () => ({ balanceRemindersRepository: { listSent: vi.fn() } }));
vi.mock("./balance-reminders.service", () => ({ balanceRemindersService: { sendOne: vi.fn(), sendNewDate: vi.fn(), bulk: vi.fn() } }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: vi.fn() } }));
vi.mock("../booking/booking-access", () => ({ assertBookingReadable: vi.fn() }));
vi.mock("../departures/departures.service", () => ({
  resolveAccess: vi.fn((scope: { orgId: string; branchId: string | null; orgRole: string }) => {
    if (!scope.orgId) throw Object.assign(new Error("Select an organisation first"), { statusCode: 403 });
    return { orgId: scope.orgId, branchId: scope.orgRole === "branch_manager" ? scope.branchId : null };
  }),
  resolveAccessFor: vi.fn(async (scope: { orgId: string; branchId: string | null; orgRole: string }) => ({ orgId: scope.orgId, branchId: scope.orgRole === "branch_manager" ? scope.branchId : null })),
}));

import { balancesService as svc } from "./balances.service";
import { balancesRepository as repo } from "./balances.repository";
import { balanceRemindersService as reminders } from "./balance-reminders.service";
import { balanceRemindersRepository as remRepo } from "./balance-reminders.repository";
import { assertBookingReadable } from "../booking/booking-access";
import { activityLogService } from "../activity-log/activity-log.service";
import type { CoreRow } from "./balances.types";

const NOW = new Date("2026-12-17T10:00:00Z");
const admin = { orgId: "o1", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: "u1" } as never;
const manager = { orgId: "o1", branchId: "b1", orgRole: "branch_manager", orgRoles: ["branch_manager"], userId: "u2" } as never;

function core(over: Partial<CoreRow> = {}): CoreRow {
  return {
    bookingId: "bk1", transactionId: "t1", clientId: "c1", orgId: "o1", branchId: "b1", isLive: true,
    firstName: "Ann", surename: "Lee", destination: "Crete", haysRef: "HAY-1", passengers: 2,
    agentId: "a1", agentName: "Agent", travelDate: "2027-03-01", createdDay: "2026-11-01",
    defaultDue: "2026-11-23", overrideDue: null, effectiveDue: "2026-11-23", daysToDue: -24, daysToTravel: 74,
    totalPence: 100000, paidPence: 0, walletPence: 0, legacyTick: false, legacyTickByName: null, legacyTickAt: null,
    cycle: 0, sentInCycle: 0, shopPhone: null, orgName: "Agency",
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.withTransaction).mockImplementation(async (fn: () => Promise<unknown>) => fn() as never);
  vi.mocked(repo.findCore).mockResolvedValue(core());
  vi.mocked(repo.findUserName).mockResolvedValue("Staff Name");
  vi.mocked(repo.listPayments).mockResolvedValue([]);
  vi.mocked(repo.latestPayments).mockResolvedValue(new Map());
  vi.mocked(repo.listDueChanges).mockResolvedValue([]);
  vi.mocked(remRepo.listSent).mockResolvedValue([]);
});

const rec = { amountPence: 40000, method: "card" as const, paidAt: "2026-12-10" };

describe("scope: every write is org-bound and shop-bound (fail closed)", () => {
  it("another organisation's booking reads as 404 and nothing is written", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(null);
    await expect(svc.recordPayment(admin, "bkX", rec, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.findCore).toHaveBeenCalledWith("o1", "bkX", "2026-12-17");
    expect(repo.insertPayment).not.toHaveBeenCalled();
  });

  it("a manager is refused another shop's booking with 403", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ branchId: "b9" }));
    await expect(svc.recordPayment(manager, "bk1", rec, NOW)).rejects.toMatchObject({ statusCode: 403 });
    await expect(svc.detail(manager, "bk1", NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.insertPayment).not.toHaveBeenCalled();
  });

  it("a platform admin with no organisation is refused", async () => {
    await expect(svc.detail({ orgId: "", branchId: null, orgRole: "platform_admin", orgRoles: [], userId: "u" } as never, "bk1", NOW)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("a payment id of another booking or agency is 404 on edit and delete", async () => {
    vi.mocked(repo.findPayment).mockResolvedValue(null);
    await expect(svc.editPayment(admin, "bk1", "pX", { amountPence: 100 }, NOW)).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.deletePayment(admin, "bk1", "pX", NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.findPayment).toHaveBeenCalledWith("o1", "bk1", "pX");
  });
});

describe("list", () => {
  beforeEach(() => vi.mocked(repo.listPage).mockResolvedValue({ rows: [], total: 0 }));

  it("opens on Balances due with no dates", async () => {
    await svc.list(admin, {}, NOW);
    expect(repo.listPage).toHaveBeenCalledWith({ orgId: "o1", branchId: null }, "2026-12-17", { filter: "due", agentId: null, q: null, dueFrom: null, dueTo: null, page: 1, pageSize: 25 });
  });

  it("passes the due dates on with the other filters, inside the manager's shop", async () => {
    await svc.list(manager, { filter: "all", agentId: "a1", q: " lee ", dueFrom: "2027-03-01", dueTo: "2027-03-31", page: "2" }, NOW);
    expect(repo.listPage).toHaveBeenCalledWith({ orgId: "o1", branchId: "b1" }, "2026-12-17", { filter: "all", agentId: "a1", q: "lee", dueFrom: "2027-03-01", dueTo: "2027-03-31", page: 2, pageSize: 25 });
  });
});

describe("recordPayment", () => {
  it("records under the booking lock, stamps who, and logs", async () => {
    await svc.recordPayment(admin, "bk1", { ...rec, note: " deposit " }, NOW);
    expect(repo.lockState).toHaveBeenCalledWith("o1", "bk1");
    expect(repo.insertPayment).toHaveBeenCalledWith({
      orgId: "o1", bookingId: "bk1", amountPence: 40000, method: "card", paidAt: "2026-12-10", note: "deposit", userId: "u1", userName: "Staff Name",
    });
    expect(activityLogService.recordEntity).toHaveBeenCalledWith(admin, "balance.payment_recorded", expect.anything(), expect.anything());
  });

  it("refuses more than is still to pay, naming the amount (400)", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ paidPence: 70000 }));
    await expect(svc.recordPayment(admin, "bk1", { ...rec, amountPence: 30001 }, NOW)).rejects.toMatchObject({ statusCode: 400, message: "That is more than the £300 still to pay." });
    expect(repo.insertPayment).not.toHaveBeenCalled();
  });

  it("takes exactly the rest", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ paidPence: 70000 }));
    await svc.recordPayment(admin, "bk1", { ...rec, amountPence: 30000 }, NOW);
    expect(repo.insertPayment).toHaveBeenCalled();
  });

  it("refuses a paid-in-full booking (409), by payments or by the old tick", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ paidPence: 100000 }));
    await expect(svc.recordPayment(admin, "bk1", rec, NOW)).rejects.toMatchObject({ statusCode: 409 });
    vi.mocked(repo.findCore).mockResolvedValue(core({ legacyTick: true }));
    await expect(svc.recordPayment(admin, "bk1", rec, NOW)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("refuses a booking that is not live (409)", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ isLive: false }));
    await expect(svc.recordPayment(admin, "bk1", rec, NOW)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("refuses a future date and a date before the booking was made", async () => {
    await expect(svc.recordPayment(admin, "bk1", { ...rec, paidAt: "2026-12-18" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.recordPayment(admin, "bk1", { ...rec, paidAt: "2026-10-31" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("refuses a zero amount", async () => {
    await expect(svc.recordPayment(admin, "bk1", { ...rec, amountPence: 0 }, NOW)).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("editPayment and deletePayment", () => {
  const payment = { id: "p1", amountPence: 40000, method: "card" as const, paidAt: "2026-12-10", note: null, createdByName: "X", createdAt: NOW };

  it("allows up to the old amount plus what is still to pay", async () => {
    vi.mocked(repo.findPayment).mockResolvedValue(payment);
    vi.mocked(repo.findCore).mockResolvedValue(core({ paidPence: 90000 }));
    await svc.editPayment(admin, "bk1", "p1", { amountPence: 50000 }, NOW);
    expect(repo.updatePayment).toHaveBeenCalledWith("o1", "bk1", "p1", { amountPence: 50000 }, "u1");
    await expect(svc.editPayment(admin, "bk1", "p1", { amountPence: 50001 }, NOW)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("lowering an amount is always fine", async () => {
    vi.mocked(repo.findPayment).mockResolvedValue(payment);
    vi.mocked(repo.findCore).mockResolvedValue(core({ paidPence: 140000, totalPence: 100000 }));
    await svc.editPayment(admin, "bk1", "p1", { amountPence: 100 }, NOW);
    expect(repo.updatePayment).toHaveBeenCalled();
  });

  it("deletes softly and logs", async () => {
    vi.mocked(repo.findPayment).mockResolvedValue(payment);
    await svc.deletePayment(admin, "bk1", "p1", NOW);
    expect(repo.softDeletePayment).toHaveBeenCalledWith("o1", "bk1", "p1", "u1");
    expect(activityLogService.recordEntity).toHaveBeenCalledWith(admin, "balance.payment_deleted", expect.anything(), expect.anything());
  });
});

describe("detail", () => {
  it("shows wallet credit as a read-only row, counted as paid, with bookedOn", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ paidPence: 20000, walletPence: 20000 }));
    const d = await svc.detail(admin, "bk1", NOW);
    const wallet = d.payments.find((p) => p.method === "wallet_credit");
    expect(wallet).toMatchObject({ id: "wallet-credit", amountPence: 20000, editable: false, label: "Wallet credit" });
    expect(d).toMatchObject({ paidPence: 20000, stillToPayPence: 80000, bookedOn: "2026-11-01", latestAllowedDue: "2027-02-15", canMoveDue: true });
  });

  it("a booking paid by the old tick reads as paid in full and exposes the tick", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ legacyTick: true, legacyTickByName: "Bo", legacyTickAt: NOW }));
    const d = await svc.detail(admin, "bk1", NOW);
    expect(d).toMatchObject({ status: "paid", paidVia: "tick", stillToPayPence: 0, paidPence: 100000, pctPaid: 100, legacyTick: { byName: "Bo" } });
  });

  it("carries the moved-from date and the next reminder stage", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ overrideDue: "2026-12-30", effectiveDue: "2026-12-30", daysToDue: 13 }));
    vi.mocked(remRepo.listSent).mockResolvedValue([{ bookingId: "bk1", stage: 1, cycle: 0, channel: "whatsapp", status: "sent", sentByName: "Bo", createdAt: NOW }]);
    const d = await svc.detail(admin, "bk1", NOW);
    expect(d).toMatchObject({ dueDate: "2026-12-30", movedFrom: "2026-11-23", status: "month" });
    expect(d.reminders).toMatchObject({ nextStage: 2, sent: [{ stage: 1, channel: "whatsapp" }] });
  });
});

describe("moveDueDate", () => {
  const body = { dueDate: "2026-12-30", restartReminders: false, tellClient: false };

  it("moves the date under the lock, records the change and does not message unless asked", async () => {
    await svc.moveDueDate(admin, "bk1", body, NOW);
    expect(repo.setDueOverride).toHaveBeenCalledWith("o1", "bk1", "2026-12-30", false, "u1");
    expect(repo.insertDueChange).toHaveBeenCalledWith(expect.objectContaining({ fromDate: "2026-11-23", toDate: "2026-12-30", clientTold: false, clientToldStatus: null }));
    expect(reminders.sendNewDate).not.toHaveBeenCalled();
  });

  it("refuses with 409 when the booking owes nothing (paid in full, or no price), checked under the lock", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ paidPence: 100000 }));
    await expect(svc.moveDueDate(admin, "bk1", body, NOW)).rejects.toMatchObject({ statusCode: 409 });
    vi.mocked(repo.findCore).mockResolvedValue(core({ totalPence: 0 }));
    await expect(svc.moveDueDate(admin, "bk1", body, NOW)).rejects.toMatchObject({ statusCode: 409 });
    vi.mocked(repo.findCore).mockResolvedValue(core({ legacyTick: true }));
    await expect(svc.moveDueDate(admin, "bk1", body, NOW)).rejects.toMatchObject({ statusCode: 409 });
    expect(repo.lockState).toHaveBeenCalled();
    expect(repo.setDueOverride).not.toHaveBeenCalled();
  });

  it("refuses today or earlier, and later than 2 weeks before travel", async () => {
    await expect(svc.moveDueDate(admin, "bk1", { ...body, dueDate: "2026-12-17" }, NOW)).rejects.toMatchObject({ statusCode: 400, message: "Pick a new date after today." });
    await expect(svc.moveDueDate(admin, "bk1", { ...body, dueDate: "2027-02-16" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.setDueOverride).not.toHaveBeenCalled();
  });

  it("tells the client when ticked and keeps the move if the message cannot be sent", async () => {
    vi.mocked(reminders.sendNewDate).mockRejectedValue(new Error("down"));
    const out = await svc.moveDueDate(admin, "bk1", { ...body, tellClient: true }, NOW);
    expect(out.newDateMessage).toMatchObject({ status: "not_sent" });
    expect(repo.insertDueChange).toHaveBeenCalledWith(expect.objectContaining({ clientTold: true, clientToldStatus: "not_sent" }));
  });
});

describe("sendReminder", () => {
  it("passes the stage through and answers with the outcome and a fresh detail", async () => {
    vi.mocked(reminders.sendOne).mockResolvedValue({ outcome: { status: "sent", channel: "whatsapp" }, core: core() });
    const out = await svc.sendReminder(admin, "bk1", { stage: 1 }, NOW);
    expect(reminders.sendOne).toHaveBeenCalledWith(admin, "bk1", 1, { batchId: null, allowHandOver: true, userName: "Staff Name" }, NOW);
    expect(out.outcome).toEqual({ status: "sent", channel: "whatsapp" });
    expect(out.detail.bookingId).toBe("bk1");
  });

  it("another shop's booking is refused before anything is sent", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ branchId: "b9" }));
    await expect(svc.sendReminder(manager, "bk1", { stage: 1 }, NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(reminders.sendOne).not.toHaveBeenCalled();
  });
});

describe("undoLegacyPaid", () => {
  it("is for admins only (a shop manager gets 403)", async () => {
    await expect(svc.undoLegacyPaid(manager, "bk1", NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.clearLegacyPaid).not.toHaveBeenCalled();
  });

  it("clears the tick and logs it, and 409s when there is no tick to undo", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ legacyTick: true }));
    await svc.undoLegacyPaid(admin, "bk1", NOW);
    expect(repo.clearLegacyPaid).toHaveBeenCalledWith("o1", "bk1", "u1", "Staff Name");
    expect(activityLogService.recordEntity).toHaveBeenCalledWith(admin, "balance.legacy_paid_undone", expect.anything(), expect.anything());
    vi.mocked(repo.findCore).mockResolvedValue(core());
    await expect(svc.undoLegacyPaid(admin, "bk1", NOW)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("bookingPayments (read-only, any staff who can read the booking)", () => {
  it("checks the booking is readable first, and 404s when it is not in the caller's agency", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(null);
    await expect(svc.bookingPayments(admin, "bk1", NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(assertBookingReadable).toHaveBeenCalledWith("bk1", admin);
    expect(repo.findCore).toHaveBeenCalledWith("o1", "bk1", "2026-12-17");
  });

  it("a caller with no agency in scope (a platform admin outside one) is 403 and reads nothing", async () => {
    const noOrg = { orgId: "", branchId: null, orgRole: "platform_admin", orgRoles: ["platform_admin"], userId: "u9" } as never;
    await expect(svc.bookingPayments(noOrg, "bk1", NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.findCore).not.toHaveBeenCalled();
    expect(repo.listPayments).not.toHaveBeenCalled();
  });

  it("returns the money without any write", async () => {
    vi.mocked(repo.findCore).mockResolvedValue(core({ paidPence: 25000 }));
    const v = await svc.bookingPayments(admin, "bk1", NOW);
    expect(v).toMatchObject({ totalPence: 100000, paidPence: 25000, stillToPayPence: 75000, paidInFull: false, dueDate: "2026-11-23" });
  });
});
