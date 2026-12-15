import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./departures.repository", () => ({
  departuresRepository: {
    listRows: vi.fn(),
    listBriefRows: vi.fn(),
    listBalanceCandidates: vi.fn(),
    findTicketsPage: vi.fn(),
    findBalancesPage: vi.fn(),
    listBookingIds: vi.fn(),
    findFacets: vi.fn(),
    findRow: vi.fn(),
    findUserName: vi.fn(),
    upsertCheck: vi.fn(),
  },
}));

vi.mock("../booking-checklist/booking-checklist.service", () => ({ bookingChecklistService: { applyDepartureCheck: vi.fn() } }));
vi.mock("../booking-checklist/booking-checklist-sync.service", () => ({ bookingChecklistSync: { syncMany: vi.fn().mockResolvedValue(0) } }));
vi.mock("../branch/branch.service", () => ({ branchService: { assertBranchInOrg: vi.fn() } }));

import { departuresService, resolveAccess } from "./departures.service";
import { branchService } from "../branch/branch.service";
import { departuresRepository as repo } from "./departures.repository";
import { bookingChecklistService } from "../booking-checklist/booking-checklist.service";
import { bookingChecklistSync } from "../booking-checklist/booking-checklist-sync.service";
import type { DepartureRawRow, StoredChecks } from "./departures.types";

const NOW = new Date("2026-10-20T10:00:00Z");

const admin = { orgId: "o1", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: "u1" } as never;
const manager = { orgId: "o1", branchId: "b1", orgRole: "branch_manager", orgRoles: ["branch_manager"], userId: "u1" } as never;

function raw(over: Partial<DepartureRawRow> = {}): DepartureRawRow {
  return {
    bookingId: "bk1", transactionId: "t1", clientId: "c1", firstName: "Ann", surename: "Lee",
    travelDate: "2026-10-22", nights: 7, travellers: 2, title: "Crete", destination: "Crete",
    operatorName: "Jet2", operatorLogoUrl: null, haysRef: "H1", supplierRef: "S1",
    checkIn: null, ticketsInHouse: null, passportInfo: null, ticketsPickUp: null, completed: null, fullyPaid: null,
    lastChangeBy: null, lastChangeByName: null, lastChangeAt: null, lastChangeWhat: null, balanceDueWeeks: null,
    ...over,
  };
}

function stored(over: Partial<StoredChecks> = {}): StoredChecks {
  return {
    checkIn: false, ticketsInHouse: false, passportInfo: false, ticketsPickUp: false, completed: false, fullyPaid: false,
    lastChangeBy: "u1", lastChangeByName: "Viewer Name", lastChangeAt: NOW, lastChangeWhat: "x",
    ...over,
  };
}

const allFour = { checkIn: true, ticketsInHouse: true, passportInfo: true, ticketsPickUp: true };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(repo.findUserName).mockResolvedValue("Viewer Name");
  vi.mocked(repo.listBalanceCandidates).mockResolvedValue([]);
  vi.mocked(bookingChecklistSync.syncMany).mockResolvedValue(0);
});

describe("resolveAccess", () => {
  it("fails closed without an organisation", () => {
    expect(() => resolveAccess({ ...(admin as object), orgId: "" } as never)).toThrowError(
      expect.objectContaining({ statusCode: 403, message: "Select an organisation first" }),
    );
  });

  it("org and platform admins see the organisation", () => {
    expect(resolveAccess(admin)).toEqual({ orgId: "o1", branchId: null });
    expect(resolveAccess({ ...(admin as object), orgRole: "platform_admin" } as never)).toEqual({ orgId: "o1", branchId: null });
  });

  it("a branch manager is held to their branch, and needs one", () => {
    expect(resolveAccess(manager)).toEqual({ orgId: "o1", branchId: "b1" });
    expect(() => resolveAccess({ ...(manager as object), branchId: null } as never)).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    );
  });
});

describe("list", () => {
  it("defaults from to today in London and maps rows with all-false checks when no row exists", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([raw()]);
    const { rows } = await departuresService.list(admin, undefined, undefined, NOW);
    expect(repo.listRows).toHaveBeenCalledWith({ orgId: "o1", branchId: null, fromYmd: "2026-10-20", toExclYmd: null });
    expect(rows[0]).toMatchObject({
      bookingId: "bk1", clientName: "Ann Lee", leadPassenger: "Ann Lee", lastChange: null,
      checks: { checkIn: false, ticketsInHouse: false, passportInfo: false, ticketsPickUp: false, completed: false, fullyPaid: false },
    });
  });

  it("London today follows BST (23:30 UTC on 20 Oct is already 21 Oct in London)", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([]);
    await departuresService.list(admin, undefined, undefined, new Date("2026-10-20T23:30:00Z"));
    expect(vi.mocked(repo.listRows).mock.calls[0][0].fromYmd).toBe("2026-10-21");
  });

  it("passes explicit from and to, and the branch for a manager", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([]);
    await departuresService.list(manager, "2026-11-01", "2026-11-08", NOW);
    expect(repo.listRows).toHaveBeenCalledWith({ orgId: "o1", branchId: "b1", fromYmd: "2026-11-01", toExclYmd: "2026-11-08" });
  });

  it("serialises the last change", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([
      raw({ lastChangeBy: "u2", lastChangeByName: "Bob", lastChangeAt: NOW, lastChangeWhat: "Check in", checkIn: true }),
    ]);
    const { rows } = await departuresService.list(admin, undefined, undefined, NOW);
    expect(rows[0].lastChange).toEqual({ by: "u2", byName: "Bob", at: NOW.toISOString(), what: "Check in" });
    expect(rows[0].checks.checkIn).toBe(true);
  });

  it("refuses without an organisation before touching the repository", async () => {
    await expect(departuresService.list({ ...(admin as object), orgId: "" } as never)).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.listRows).not.toHaveBeenCalled();
  });
});

describe("ticketsPage", () => {
  it("defaults to to do, page 1, 25 a page, from London today, and maps the rows", async () => {
    vi.mocked(repo.findTicketsPage).mockResolvedValue({ rows: [raw()], total: 1 });
    const out = await departuresService.ticketsPage(admin, {}, NOW);
    expect(repo.findTicketsPage).toHaveBeenCalledWith({
      orgId: "o1", branchId: null, todayYmd: "2026-10-20", show: "todo", q: null, operator: null, limit: 25, offset: 0,
    });
    expect(out).toMatchObject({ total: 1, page: 1, pageSize: 25 });
    expect(out.rows[0]).toMatchObject({ bookingId: "bk1", clientName: "Ann Lee" });
  });

  it("turns the page into an offset, trims the search and passes the filters; a manager is held to their branch", async () => {
    vi.mocked(repo.findTicketsPage).mockResolvedValue({ rows: [], total: 80 });
    const out = await departuresService.ticketsPage(manager, { show: "all", q: "  rhodes ", operator: "TUI", page: 3, pageSize: 10 }, NOW);
    expect(repo.findTicketsPage).toHaveBeenCalledWith({
      orgId: "o1", branchId: "b1", todayYmd: "2026-10-20", show: "all", q: "rhodes", operator: "TUI", limit: 10, offset: 20,
    });
    expect(out).toMatchObject({ total: 80, page: 3, pageSize: 10 });
  });

  it("a blank search is no search", async () => {
    vi.mocked(repo.findTicketsPage).mockResolvedValue({ rows: [], total: 0 });
    await departuresService.ticketsPage(admin, { q: "   " }, NOW);
    expect(vi.mocked(repo.findTicketsPage).mock.calls[0][0].q).toBeNull();
  });

  it("narrows an admin to the chosen branch (checked against the organisation) and refuses another branch to a manager", async () => {
    vi.mocked(repo.findTicketsPage).mockResolvedValue({ rows: [], total: 0 });
    await departuresService.ticketsPage(admin, { branchId: "b2" }, NOW);
    expect(branchService.assertBranchInOrg).toHaveBeenCalledWith("b2", "o1");
    expect(vi.mocked(repo.findTicketsPage).mock.calls[0][0].branchId).toBe("b2");
    await expect(departuresService.ticketsPage(manager, { branchId: "b2" }, NOW)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("refuses without an organisation before touching the repository", async () => {
    await expect(departuresService.ticketsPage({ ...(admin as object), orgId: "" } as never, {}, NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.findTicketsPage).not.toHaveBeenCalled();
  });

  it("syncs the page's own bookings and reads the page again only when that changed something", async () => {
    vi.mocked(repo.findTicketsPage).mockResolvedValue({ rows: [raw({ bookingId: "a" }), raw({ bookingId: "b" })], total: 2 });
    await departuresService.ticketsPage(admin, {}, NOW);
    expect(bookingChecklistSync.syncMany).toHaveBeenCalledWith(["a", "b"]);
    expect(repo.findTicketsPage).toHaveBeenCalledTimes(1);

    vi.mocked(repo.findTicketsPage).mockClear();
    vi.mocked(bookingChecklistSync.syncMany).mockResolvedValue(1);
    vi.mocked(repo.findTicketsPage)
      .mockResolvedValueOnce({ rows: [raw({ bookingId: "a" })], total: 1 })
      .mockResolvedValueOnce({ rows: [raw({ bookingId: "a", passportInfo: true })], total: 1 });
    const out = await departuresService.ticketsPage(admin, {}, NOW);
    expect(repo.findTicketsPage).toHaveBeenCalledTimes(2);
    expect(out.rows[0].checks.passportInfo).toBe(true);
  });
});

describe("balancesPage", () => {
  it("defaults to not paid, maps dueNow from the weeks against London today, and passes the supplier", async () => {
    vi.mocked(repo.findBalancesPage).mockResolvedValue({ rows: [raw({ travelDate: "2026-10-22", balanceDueWeeks: 14 })], total: 1 });
    const out = await departuresService.balancesPage(admin, { supplier: "Jet2", q: "S1", page: 2 }, NOW);
    expect(repo.findBalancesPage).toHaveBeenCalledWith({
      orgId: "o1", branchId: null, todayYmd: "2026-10-20", show: "unpaid", q: "S1", supplier: "Jet2", limit: 25, offset: 25,
    });
    expect(out).toMatchObject({ total: 1, page: 2, pageSize: 25 });
    expect(out.rows[0].dueNow).toBe(true);
  });

  it("syncs the page's bookings and re-reads when something changed", async () => {
    vi.mocked(bookingChecklistSync.syncMany).mockResolvedValue(2);
    vi.mocked(repo.findBalancesPage).mockResolvedValue({ rows: [raw({ bookingId: "a" })], total: 1 });
    await departuresService.balancesPage(admin, {}, NOW);
    expect(bookingChecklistSync.syncMany).toHaveBeenCalledWith(["a"]);
    expect(repo.findBalancesPage).toHaveBeenCalledTimes(2);
  });

  it("refuses a manager asking for another branch", async () => {
    await expect(departuresService.balancesPage(manager, { branchId: "b9" }, NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(repo.findBalancesPage).not.toHaveBeenCalled();
  });
});

describe("facets", () => {
  const counts = {
    ticketCounts: { total: 3, done: 1, todo: 2, noPassport: 1, leavingSoon: 1 },
    balanceCounts: { total: 3, paid: 1, unpaid: 2, dueNow: 1, notDueYet: 1 },
  };

  it("syncs the whole scope first, then reads the counts; operators and suppliers are distinct and sorted", async () => {
    vi.mocked(repo.listBookingIds).mockResolvedValue(["a", "b", "c"]);
    vi.mocked(repo.findFacets).mockResolvedValue({ ...counts, operatorNames: ["TUI", "Jet2holidays", "TUI", " "] });
    const order: string[] = [];
    vi.mocked(bookingChecklistSync.syncMany).mockImplementation(async () => { order.push("sync"); return 0; });
    vi.mocked(repo.findFacets).mockImplementationOnce(async () => {
      order.push("facets");
      return { ...counts, operatorNames: ["TUI", "Jet2holidays", "TUI", " "] };
    });
    const out = await departuresService.facets(admin, undefined, NOW);
    expect(repo.listBookingIds).toHaveBeenCalledWith({ orgId: "o1", branchId: null, fromYmd: "2026-10-20", toExclYmd: null });
    expect(bookingChecklistSync.syncMany).toHaveBeenCalledWith(["a", "b", "c"]);
    expect(order).toEqual(["sync", "facets"]);
    expect(repo.findFacets).toHaveBeenCalledWith({ orgId: "o1", branchId: null, todayYmd: "2026-10-20" });
    expect(out).toEqual({ ...counts, operators: ["Jet2holidays", "TUI"], suppliers: ["Jet2holidays", "TUI"] });
  });

  it("is held to the manager's branch and refuses another one", async () => {
    vi.mocked(repo.listBookingIds).mockResolvedValue([]);
    vi.mocked(repo.findFacets).mockResolvedValue({ ...counts, operatorNames: [] });
    await departuresService.facets(manager, undefined, NOW);
    expect(vi.mocked(repo.findFacets).mock.calls[0][0].branchId).toBe("b1");
    await expect(departuresService.facets(manager, "b2", NOW)).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("summary", () => {
  it("counts over one list query from today to today + days", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([
      raw({ bookingId: "a", travelDate: "2026-10-21" }),
      raw({ bookingId: "b", travelDate: "2026-10-26", passportInfo: true, fullyPaid: true, completed: true }),
    ]);
    const s = await departuresService.summary(admin, 7, NOW);
    expect(repo.listRows).toHaveBeenCalledTimes(1);
    expect(repo.listRows).toHaveBeenCalledWith({ orgId: "o1", branchId: null, fromYmd: "2026-10-20", toExclYmd: "2026-10-28" });
    expect(s).toEqual({
      days: 7, upcoming: 2, notCompleted: 1, passportMissing: 1, leavingSoonNotCompleted: 1, notPaid: 1, notPaidSoon: 1,
      travellers: 4, missingBeforeTravel: 1 + 2 + 1, missingBreakdown: { notPaid: 1, ticketsNotIn: 2, passportMissing: 1 },
      balancesDueByDeparture: { within7Days: 0, days8to14: 0, laterThisMonth: 0, afterThisMonth: 0, total: 0 },
    });
  });

  it("defaults to 7 days", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([]);
    const s = await departuresService.summary(manager, undefined, NOW);
    expect(s.days).toBe(7);
    expect(repo.listRows).toHaveBeenCalledWith(expect.objectContaining({ branchId: "b1", toExclYmd: "2026-10-28" }));
  });
});

describe("summary branch scope", () => {
  it("the alert tiles' counts come from the due set: not-paid-in-window and leaving-soon only count balance-due bookings", async () => {
    // NOW = 2026-10-20. Window is 14 days. A 0-week operator booking 3 days out is NOT due (due only on the travel day).
    vi.mocked(repo.listRows).mockResolvedValue([
      raw({ bookingId: "due", travelDate: "2026-10-23", balanceDueWeeks: 14 }),
      raw({ bookingId: "zero-weeks", travelDate: "2026-10-23", balanceDueWeeks: 0 }),
      raw({ bookingId: "zero-weeks-today", travelDate: "2026-10-20", balanceDueWeeks: 0 }),
      raw({ bookingId: "paid", travelDate: "2026-10-23", fullyPaid: true }),
    ]);
    const s = await departuresService.summary(admin, 14, NOW);
    expect(s.notPaid).toBe(2); // "due" and "zero-weeks-today"
    expect(s.notPaidSoon).toBe(2);
    expect(s.missingBreakdown.notPaid).toBe(2);
  });

  it("an org admin can narrow to a branch in the organisation", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([]);
    await departuresService.list(admin, undefined, undefined, NOW, "b2");
    expect(branchService.assertBranchInOrg).toHaveBeenCalledWith("b2", "o1");
    expect(repo.listRows).toHaveBeenCalledWith(expect.objectContaining({ branchId: "b2" }));
    await departuresService.summary(admin, 14, NOW, "b2");
    expect(repo.listBalanceCandidates).toHaveBeenCalledWith(expect.objectContaining({ branchId: "b2" }));
  });

  it("a branch outside the organisation is rejected before any read", async () => {
    vi.mocked(branchService.assertBranchInOrg).mockRejectedValue(Object.assign(new Error("Branch not found"), { statusCode: 404 }));
    await expect(departuresService.list(admin, undefined, undefined, NOW, "bx")).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.listRows).not.toHaveBeenCalled();
  });

  it("a branch manager may only name their own branch", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([]);
    await expect(departuresService.list(manager, undefined, undefined, NOW, "b2")).rejects.toMatchObject({ statusCode: 403 });
    await departuresService.list(manager, undefined, undefined, NOW, "b1");
    expect(repo.listRows).toHaveBeenCalledWith(expect.objectContaining({ branchId: "b1" }));
  });

  it("list rows carry travellers and the ids needed to link to the booking", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([raw()]);
    const { rows } = await departuresService.list(admin, undefined, undefined, NOW);
    expect(rows[0]).toMatchObject({ travellers: 2, bookingId: "bk1", clientId: "c1", transactionId: "t1" });
  });
});

describe("setCheck", () => {
  const checklistResult = (over: Partial<StoredChecks> = {}, notice?: string) => ({ stored: stored(over), ...(notice ? { notice } : {}) });

  it("404s a booking outside the scope and writes nothing", async () => {
    vi.mocked(repo.findRow).mockResolvedValue(null);
    await expect(departuresService.setCheck(manager, "bk9", "checkIn", true, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.findRow).toHaveBeenCalledWith({ orgId: "o1", branchId: "b1", fromYmd: null, toExclYmd: null, bookingId: "bk9" });
    expect(repo.upsertCheck).not.toHaveBeenCalled();
    expect(bookingChecklistService.applyDepartureCheck).not.toHaveBeenCalled();
  });

  it("ticks a check through the checklist, stamps who and when, and returns the stored row", async () => {
    vi.mocked(repo.findRow).mockResolvedValue(raw());
    vi.mocked(bookingChecklistService.applyDepartureCheck).mockResolvedValue(checklistResult({ checkIn: true, lastChangeWhat: "Check in" }));
    const row = await departuresService.setCheck(admin, "bk1", "checkIn", true, NOW);
    expect(bookingChecklistService.applyDepartureCheck).toHaveBeenCalledWith({
      bookingId: "bk1", key: "checkIn", value: true, actor: { type: "staff", id: "u1", name: "Viewer Name" }, stampWhat: "Check in", now: NOW,
    });
    expect(repo.upsertCheck).not.toHaveBeenCalled();
    expect(row.checks.checkIn).toBe(true);
    expect(row.lastChange).toEqual({ by: "u1", byName: "Viewer Name", at: NOW.toISOString(), what: "Check in" });
    expect(row).not.toHaveProperty("notice");
  });

  it("passes the checklist's notice through (an untick the data keeps done)", async () => {
    vi.mocked(repo.findRow).mockResolvedValue(raw({ ...allFour }));
    vi.mocked(bookingChecklistService.applyDepartureCheck).mockResolvedValue(
      checklistResult({ ...allFour }, "Still done: boarding passes are in for everyone"),
    );
    const row = await departuresService.setCheck(admin, "bk1", "checkIn", false, NOW);
    expect(row.notice).toBe("Still done: boarding passes are in for everyone");
    expect(row.checks.checkIn).toBe(true);
  });

  it("stamps the unticked, completed, reopened and paid texts", async () => {
    vi.mocked(repo.findRow).mockResolvedValue(raw({ ...allFour, completed: true }));
    vi.mocked(bookingChecklistService.applyDepartureCheck).mockResolvedValue(checklistResult());
    vi.mocked(repo.upsertCheck).mockResolvedValue(stored());
    const whatFor = async (key: Parameters<typeof departuresService.setCheck>[2], value: boolean) => {
      await departuresService.setCheck(admin, "bk1", key, value, NOW);
      return key === "fullyPaid"
        ? vi.mocked(repo.upsertCheck).mock.lastCall?.[3].what
        : vi.mocked(bookingChecklistService.applyDepartureCheck).mock.lastCall?.[0].stampWhat;
    };
    expect(await whatFor("passportInfo", false)).toBe("Passport info unticked");
    expect(await whatFor("ticketsInHouse", false)).toBe("Tickets in house unticked");
    expect(await whatFor("ticketsPickUp", false)).toBe("Tickets pick up unticked");
    expect(await whatFor("checkIn", false)).toBe("Check in unticked");
    expect(await whatFor("completed", false)).toBe("Reopened");
    expect(await whatFor("completed", true)).toBe("Completed");
    expect(await whatFor("fullyPaid", true)).toBe("Fully paid");
    expect(await whatFor("fullyPaid", false)).toBe("Marked not paid");
  });

  it("refuses completed=true until the four checks are ticked (400)", async () => {
    vi.mocked(repo.findRow).mockResolvedValue(raw({ checkIn: true, ticketsInHouse: true, passportInfo: true, ticketsPickUp: false }));
    await expect(departuresService.setCheck(admin, "bk1", "completed", true, NOW)).rejects.toMatchObject({
      statusCode: 400,
      message: "Tick the four checks first",
    });
    expect(repo.upsertCheck).not.toHaveBeenCalled();
    expect(bookingChecklistService.applyDepartureCheck).not.toHaveBeenCalled();
  });

  it("allows completed=true once the four are ticked (delegated to the checklist)", async () => {
    vi.mocked(repo.findRow).mockResolvedValue(raw(allFour));
    vi.mocked(bookingChecklistService.applyDepartureCheck).mockResolvedValue(checklistResult({ ...allFour, completed: true }));
    const row = await departuresService.setCheck(admin, "bk1", "completed", true, NOW);
    expect(bookingChecklistService.applyDepartureCheck).toHaveBeenCalledWith(expect.objectContaining({ key: "completed", value: true, stampWhat: "Completed" }));
    expect(row.checks.completed).toBe(true);
  });

  it("the paid tick is NOT part of the checklist: it keeps its own single-column write", async () => {
    vi.mocked(repo.findRow).mockResolvedValue(raw(allFour));
    vi.mocked(repo.upsertCheck).mockResolvedValue(stored());
    await departuresService.setCheck(admin, "bk1", "fullyPaid", false, NOW);
    expect(vi.mocked(repo.upsertCheck).mock.lastCall?.[2]).toEqual({ fullyPaid: false });
    expect(bookingChecklistService.applyDepartureCheck).not.toHaveBeenCalled();
  });

  it("records no user when the scope has none", async () => {
    vi.mocked(repo.findRow).mockResolvedValue(raw());
    vi.mocked(bookingChecklistService.applyDepartureCheck).mockResolvedValue(checklistResult());
    await departuresService.setCheck({ ...(admin as object), userId: null } as never, "bk1", "checkIn", true, NOW);
    expect(repo.findUserName).not.toHaveBeenCalled();
    expect(vi.mocked(bookingChecklistService.applyDepartureCheck).mock.lastCall?.[0].actor).toEqual({ type: "staff", id: null, name: null });
  });
});

describe("list and summary sync the derived ticks first (best effort)", () => {
  it("list syncs the bookings it returns and re-reads only when something changed", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([raw({ bookingId: "a" }), raw({ bookingId: "b" })]);
    vi.mocked(bookingChecklistSync.syncMany).mockResolvedValue(0);
    await departuresService.list(admin, undefined, undefined, NOW);
    expect(bookingChecklistSync.syncMany).toHaveBeenCalledWith(["a", "b"]);
    expect(repo.listRows).toHaveBeenCalledTimes(1);

    vi.mocked(repo.listRows).mockClear();
    vi.mocked(repo.listRows).mockResolvedValue([raw({ bookingId: "a" })]);
    vi.mocked(bookingChecklistSync.syncMany).mockResolvedValue(1);
    await departuresService.list(admin, undefined, undefined, NOW);
    expect(repo.listRows).toHaveBeenCalledTimes(2);
  });

  it("a failing sync never fails the list or the summary (the sync swallows its own errors and reports 0)", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([raw()]);
    vi.mocked(bookingChecklistSync.syncMany).mockResolvedValue(0);
    await expect(departuresService.list(admin, undefined, undefined, NOW)).resolves.toMatchObject({ rows: [expect.anything()] });
    await expect(departuresService.summary(admin, 7, NOW)).resolves.toMatchObject({ upcoming: 1 });
  });
});

describe("summary balancesDueByDeparture (final-balance rule)", () => {
  // NOW is 2026-10-20 (London). 14 weeks = 98 days -> 2027-01-26; 16 weeks = 112 days -> 2027-02-09.
  it("asks for upcoming unpaid candidates in scope and keeps only those inside their operator's weeks", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([]);
    vi.mocked(repo.listBalanceCandidates).mockResolvedValue([
      { travelDate: "2026-10-20", balanceDueWeeks: 14 }, // departs today: in, 0-7 bucket
      { travelDate: "2026-10-19", balanceDueWeeks: 14 }, // departed yesterday: out
      { travelDate: "2026-10-30", balanceDueWeeks: 14 }, // 8-14 bucket
      { travelDate: "2027-01-26", balanceDueWeeks: 14 }, // boundary day: in
      { travelDate: "2027-01-27", balanceDueWeeks: 14 }, // one day before the window: out
      { travelDate: "2027-02-09", balanceDueWeeks: 16 }, // 16 week boundary: in
      { travelDate: "2027-02-10", balanceDueWeeks: 16 }, // out
      { travelDate: "2027-01-26", balanceDueWeeks: null }, // no operator: 14 weeks, in
      { travelDate: "2027-01-27", balanceDueWeeks: null }, // no operator: out
    ]);
    const s = await departuresService.summary(admin, 14, NOW);
    expect(repo.listBalanceCandidates).toHaveBeenCalledWith({ orgId: "o1", branchId: null, fromYmd: "2026-10-20", toExclYmd: null });
    expect(s.balancesDueByDeparture).toEqual({ within7Days: 1, days8to14: 1, laterThisMonth: 0, afterThisMonth: 3, total: 5 });
  });

  it("is zero when nothing is past its final balance date", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([]);
    vi.mocked(repo.listBalanceCandidates).mockResolvedValue([{ travelDate: "2027-06-01", balanceDueWeeks: 14 }]);
    const s = await departuresService.summary(admin, 14, NOW);
    expect(s.balancesDueByDeparture.total).toBe(0);
  });

  it("an operator with 0 weeks and a booking 3 days out is not due; 16 weeks is due earlier than 14; the tiles' within-7 bucket is from the same set", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([]);
    vi.mocked(repo.listBalanceCandidates).mockResolvedValue([
      { travelDate: "2026-10-23", balanceDueWeeks: 0 }, // 3 days out, 0 weeks: not due
      { travelDate: "2026-10-23", balanceDueWeeks: 14 }, // due, 0-7 bucket
      { travelDate: "2027-02-09", balanceDueWeeks: 16 }, // due on its 16 week boundary
      { travelDate: "2027-02-09", balanceDueWeeks: 14 }, // not due yet
    ]);
    const s = await departuresService.summary(admin, 14, NOW);
    expect(s.balancesDueByDeparture).toMatchObject({ within7Days: 1, total: 2 });
  });

  it("the list rows carry finalBalanceDate and dueNow from the same rule, and a tick clears dueNow", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([
      raw({ bookingId: "a", travelDate: "2026-12-01", balanceDueWeeks: 14 }), // final balance 2026-08-25: due
      raw({ bookingId: "b", travelDate: "2027-03-01", balanceDueWeeks: 16 }), // final balance 2026-11-09: not due yet
      raw({ bookingId: "c", travelDate: "2026-12-01", balanceDueWeeks: null, fullyPaid: true }), // paid: never due
    ]);
    const { rows } = await departuresService.list(admin, undefined, undefined, NOW);
    expect(rows.map((r) => [r.finalBalanceDate, r.dueNow])).toEqual([["2026-08-25", true], ["2026-11-09", false], ["2026-08-25", false]]);

    vi.mocked(repo.findRow).mockResolvedValue(raw({ bookingId: "a", travelDate: "2026-12-01", balanceDueWeeks: 14 }));
    vi.mocked(repo.upsertCheck).mockResolvedValue(stored({ fullyPaid: true }));
    expect((await departuresService.setCheck(admin, "a", "fullyPaid", true, NOW)).dueNow).toBe(false);
    vi.mocked(repo.upsertCheck).mockResolvedValue(stored({ fullyPaid: false }));
    expect((await departuresService.setCheck(admin, "a", "fullyPaid", false, NOW)).dueNow).toBe(true);
  });

  it("narrows candidates to the requested branch", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([]);
    await departuresService.summary(admin, 14, NOW, "b2");
    expect(repo.listBalanceCandidates).toHaveBeenCalledWith(expect.objectContaining({ orgId: "o1", branchId: "b2" }));
  });
});

describe("list limit", () => {
  it("passes the limit to the repository, after the soonest-first ordering done in SQL", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([raw({ bookingId: "a" })]);
    await departuresService.list(admin, undefined, undefined, NOW, undefined, 6);
    expect(repo.listRows).toHaveBeenCalledWith({ orgId: "o1", branchId: null, fromYmd: "2026-10-20", toExclYmd: null, limit: 6 });
  });

  it("leaves limit out when none is asked for", async () => {
    vi.mocked(repo.listRows).mockResolvedValue([]);
    await departuresService.list(admin, undefined, undefined, NOW);
    expect(vi.mocked(repo.listRows).mock.calls[0][0]).not.toHaveProperty("limit");
  });
});

describe("departuresService.briefRows (the Daily Brief's bounded read)", () => {
  beforeEach(() => {
    vi.mocked(repo.listBriefRows).mockResolvedValue([raw()]);
    vi.mocked(bookingChecklistSync.syncMany).mockResolvedValue(0);
  });

  it("asks only for today up to today + days, plus balances due by the given date, never an open-ended list", async () => {
    const out = await departuresService.briefRows(admin, { days: 7, balanceDueByYmd: "2026-10-25" }, new Date("2026-10-20T10:00:00Z"));
    expect(repo.listBriefRows).toHaveBeenCalledWith({ orgId: "o1", branchId: null, fromYmd: "2026-10-20", toExclYmd: "2026-10-28", balanceDueByYmd: "2026-10-25" });
    expect(repo.listRows).not.toHaveBeenCalled();
    expect(out).toHaveLength(1);
  });

  it("narrows to one shop, and refuses a shop of another agency", async () => {
    await departuresService.briefRows(admin, { days: 7, balanceDueByYmd: "2026-10-25" }, NOW, "b9");
    expect(branchService.assertBranchInOrg).toHaveBeenCalledWith("b9", "o1");
    expect(repo.listBriefRows).toHaveBeenCalledWith(expect.objectContaining({ branchId: "b9" }));
  });

  it("syncs the derived ticks at most once per agency per 10 minutes, not on every call", async () => {
    const later = (min: number) => new Date(Date.UTC(2027, 0, 1, 10, min));
    const scope = { ...(admin as object), orgId: "o-sync" } as never;
    await departuresService.briefRows(scope, { days: 7, balanceDueByYmd: "2027-01-03" }, later(0));
    await departuresService.briefRows(scope, { days: 7, balanceDueByYmd: "2027-01-03" }, later(1));
    await departuresService.briefRows(scope, { days: 7, balanceDueByYmd: "2027-01-03" }, later(9));
    expect(bookingChecklistSync.syncMany).toHaveBeenCalledTimes(1);
    expect(bookingChecklistSync.syncMany).toHaveBeenCalledWith(["bk1"]);
    await departuresService.briefRows(scope, { days: 7, balanceDueByYmd: "2027-01-03" }, later(11));
    expect(bookingChecklistSync.syncMany).toHaveBeenCalledTimes(2);
  });

  it("reads again after a sync only when it changed something", async () => {
    vi.mocked(bookingChecklistSync.syncMany).mockResolvedValue(2);
    await departuresService.briefRows({ ...(admin as object), orgId: "o-changed" } as never, { days: 7, balanceDueByYmd: "2027-02-03" }, new Date("2027-02-01T10:00:00Z"));
    expect(repo.listBriefRows).toHaveBeenCalledTimes(2);
  });
});
