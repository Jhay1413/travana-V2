import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import type { IsellOverview } from "@shared/isell-import/isell-overview.contract";
import type { IsellBookingImportRow, NeonClient } from "@shared/schema";
import type { Scope } from "../../utils/scope";
import { AppError } from "../../utils/error-handler";

// Every collaborator is faked: no database, no iSell, no AI provider, no message is ever sent from these tests.
const h = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  return {
    store,
    repo: {} as Record<string, ReturnType<typeof vi.fn>>,
    fakes: {} as Record<string, ReturnType<typeof vi.fn>>,
  };
});

vi.mock("./isell-import.repository", () => ({ isellImportRepository: h.repo }));
vi.mock("../isell-reader/isell-reader.secret", () => ({ sealSecret: (s: string) => `sealed:${Buffer.from(s).toString("base64")}`, openSecret: (s: string) => Buffer.from(s.replace("sealed:", ""), "base64").toString() }));
vi.mock("../isell-reader/isell-reader.service", () => ({ isellReaderService: { readBookingForImport: (...a: unknown[]) => h.fakes.read(...a) } }));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: { requestState: (...a: unknown[]) => h.fakes.requestState(...a), pause: (...a: unknown[]) => h.fakes.pause(...a) } }));
vi.mock("../isell-settings/isell-settings.repository", () => ({ isellSettingsRepository: { upsert: (...a: unknown[]) => h.fakes.noteError(...a) } }));
vi.mock("../branch-member/branch-member.repository", () => ({ branchMemberRepository: { findActiveContextByUserIdInOrg: (...a: unknown[]) => h.fakes.memberContext(...a) } }));
vi.mock("./isell-import.catalogue-ai", () => ({ openAiLocationChooser: { chooseCountry: (...a: unknown[]) => h.fakes.chooseCountry(...a), chooseDestination: (...a: unknown[]) => h.fakes.chooseDestination(...a) } }));
vi.mock("./isell-import.ai", () => ({ openAiElementReader: { readElement: (...a: unknown[]) => h.fakes.ai(...a) } }));
vi.mock("../neon-client/neon-client.service", () => ({ neonClientService: { findLeadMatches: (...a: unknown[]) => h.fakes.findMatches(...a), createNeonClient: (...a: unknown[]) => h.fakes.createClient(...a) } }));
vi.mock("../neon-client/neon-client.repository", () => ({ neonClientRepository: { findById: (...a: unknown[]) => h.fakes.clientById(...a), update: (...a: unknown[]) => h.fakes.clientUpdate(...a) } }));
vi.mock("../transaction/transaction.service", () => ({ prepareNewDeal: (...a: unknown[]) => h.fakes.prepareDeal(...a) }));
vi.mock("../transaction/transaction.repository", () => ({ transactionRepository: { createWithBookingAndChildren: (...a: unknown[]) => h.fakes.createBooking(...a) } }));
vi.mock("../booking/booking.repository", () => ({ bookingRepository: { addTransfer: (...a: unknown[]) => h.fakes.addTransfer(...a), setCreatedAt: (...a: unknown[]) => h.fakes.setCreatedAt(...a), bookingInScope: (...a: unknown[]) => h.fakes.bookingInScope(...a), countByClientId: (...a: unknown[]) => h.fakes.countBookings(...a) } }));
vi.mock("../client-passenger/client-passenger.repository", () => ({
  clientPassengerRepository: { ensureLead: (...a: unknown[]) => h.fakes.ensureLead(...a), findByClient: (...a: unknown[]) => h.fakes.findPassengers(...a), create: (...a: unknown[]) => h.fakes.createPassenger(...a) },
}));
vi.mock("../booking-checklist/booking-passenger.repository", () => ({ bookingPassengerRepository: { replace: (...a: unknown[]) => h.fakes.linkPassengers(...a) } }));
vi.mock("../booking-checklist/booking-checklist-sync.service", () => ({ bookingChecklistSync: { syncBooking: (...a: unknown[]) => h.fakes.syncChecklist(...a), syncClient: (...a: unknown[]) => h.fakes.syncClient(...a) }, staffActor: async () => ({ type: "staff", id: "u1", name: "Test Agent" }) }));
vi.mock("../booking-checklist/booking-history.repository", () => ({ bookingHistoryRepository: { insertMany: (...a: unknown[]) => h.fakes.history(...a) } }));
vi.mock("../balances/balances.repository", () => ({ balancesRepository: { lockState: (...a: unknown[]) => h.fakes.lockState(...a), setDueOverride: (...a: unknown[]) => h.fakes.setDue(...a) } }));
vi.mock("../isell-check/isell-check.service", () => ({ isellCheckService: { submitFromReader: (...a: unknown[]) => h.fakes.submitReceipts(...a) } }));
vi.mock("../quote/quote.repository", () => ({ newQuoteRepository: { replaceChildPassengers: (...a: unknown[]) => h.fakes.childAges(...a) } }));
vi.mock("../referral/referral.service", () => ({ referralService: { ensureReferralForBooking: (...a: unknown[]) => h.fakes.referral(...a) } }));
vi.mock("../../../services/vipEnrollment.service", () => ({ vipEnrollmentService: { enrollClient: (...a: unknown[]) => h.fakes.vip(...a) } }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: (...a: unknown[]) => h.fakes.activity(...a) } }));
vi.mock("../tour-operator/tour-operator-link.service", () => ({ tourOperatorLinkService: { findLinkedOperatorByName: (...a: unknown[]) => h.fakes.findOperator(...a), assertOperatorsLinked: (...a: unknown[]) => h.fakes.assertLinked(...a), isOperatorLinked: (...a: unknown[]) => h.fakes.isLinked(...a) } }));
vi.mock("./isell-operator-alias.repository", () => ({ isellOperatorAliasRepository: { findByKey: (...a: unknown[]) => h.fakes.aliasByKey(...a) } }));
// A message to the customer must never be triggered: nothing in this flow may touch the SMS module.
vi.mock("../sms/sms.service", () => ({ fireAutoTriggerForClient: (...a: unknown[]) => h.fakes.sms(...a) }));

import { IsellReaderError } from "../isell-reader/isell-reader.errors";
import { fixture } from "../isell-reader/isell-reader.fixtures";
import { parseOverview } from "../isell-reader/isell-reader.overview-parser";
import { resetPreviewLimit } from "./isell-import.preview-limit";
import { failureCodeFor, isellImportService } from "./isell-import.service";

const NOW = new Date("2026-12-21T12:00:00Z");

const READ: IsellBookingRead = {
  haysRef: "HAY-1000001",
  isellBookingId: "10000001",
  bookedOn: "2026-03-05",
  departureDate: "2027-09-11",
  bookingStatus: "Confirmed",
  dueDate: "2027-07-12",
  balanceDuePence: 120000,
  tradingName: "Test Travel Deals",
  receipts: [{ id: "20000001", date: "2026-03-05", method: "Visa Debit", totalPence: 150000, cardFeePence: 0, unapportionedPence: 150000 }],
  refunds: [],
};

const scopeOf = (over: Partial<Scope> = {}): Scope => ({ orgId: "org-1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false, ...over });
const agent = scopeOf();
const admin = scopeOf({ orgRole: "org_admin", orgRoles: ["org_admin"], userId: "admin-1", branchId: null });
const manager = scopeOf({ orgRole: "branch_manager", orgRoles: ["branch_manager"], userId: "m1" });

const clientRow = (over: Partial<NeonClient> = {}): NeonClient => ({ id: "client-1", status: "active", deletedAt: null, firstName: "Test", surename: "Customer", phoneNumber: "07700900001", email: "test.customer@example.test", title: "Mr", DOB: "1985-02-01", ...over }) as NeonClient;

function row(over: Partial<IsellBookingImportRow> = {}): IsellBookingImportRow {
  return {
    id: "imp-1",
    orgId: "org-1",
    haysRef: "HAY-1000001",
    requestedBy: "u1",
    branchId: "b1",
    status: "reading",
    resultBookingId: null,
    resultClientId: null,
    problems: [],
    reviewEnc: null,
    reviewExpiresAt: null,
    snapshot: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

const overviewOf = (name = "overview-package.html"): IsellOverview => parseOverview(fixture(name));

function setRow(r: IsellBookingImportRow) {
  h.store.set(r.id, r as unknown as Record<string, unknown>);
}
const stored = (id = "imp-1") => h.store.get(id) as unknown as IsellBookingImportRow;

beforeEach(() => {
  resetPreviewLimit();
  h.store.clear();
  const f = (name: string, impl?: (...a: never[]) => unknown) => {
    h.fakes[name] = vi.fn(impl as never);
    return h.fakes[name];
  };
  const r = (name: string, impl: (...a: never[]) => unknown) => {
    h.repo[name] = vi.fn(impl as never);
  };
  // fakes
  f("requestState", async () => ({ mode: "reader", block: null }));
  f("read", async () => ({ overview: overviewOf(), read: READ }));
  f("ai", async () => null);
  f("findMatches", async () => []);
  f("createClient", async () => clientRow({ id: "client-new" }));
  f("clientById", async (id: string) => (id === "client-1" || id === "client-2" ? clientRow({ id }) : undefined));
  f("clientUpdate", async (id: string, patch: object) => clientRow({ id, ...patch }));
  f("prepareDeal", async (raw: object) => ({ ...raw, org_id: "org-1", branch_id: "b1" }));
  f("createBooking", async () => ({ transaction: { id: "tx-1" }, booking: { id: "bk-1" } }));
  f("addTransfer", async () => ({}));
  f("bookingInScope", async () => false);
  f("countBookings", async () => 1);
  f("ensureLead", async () => ({ id: "lead-row" }));
  f("findPassengers", async () => []);
  let nextPassenger = 0;
  f("createPassenger", async (_clientId: string, fields: object) => ({ id: `p-${(nextPassenger += 1)}`, isLead: false, ...fields }));
  f("linkPassengers", async () => undefined);
  f("syncChecklist", async () => 1);
  f("history", async () => undefined);
  f("lockState", async () => ({ reminderCycle: 0, dueDateOverride: null }));
  f("setDue", async () => undefined);
  f("submitReceipts", async () => ({ kind: "stored", result: { status: "created", checkId: "chk-1", bookingId: "bk-1", serverFlags: [] }, created: 1, linked: 0, replaced: 0 }));
  f("childAges", async () => undefined);
  f("referral", async () => undefined);
  f("vip", async () => undefined);
  f("activity", () => undefined);
  f("findOperator", async () => ({ id: "op-1", name: "Test Operator Holidays" }));
  f("sms", async () => undefined);
  f("pause", async () => undefined);
  f("noteError", async () => undefined);
  f("memberContext", async (userId: string) => ({ branchId: "b1", orgRole: "agent", branchType: "shop", ownerUserId: null, userId }));
  f("setCreatedAt", async () => undefined);
  f("syncClient", async () => 1);
  f("assertLinked", async () => undefined);
  f("chooseCountry", async () => null);
  f("chooseDestination", async () => null);
  f("aliasByKey", async () => null);
  f("isLinked", async () => true);
  // repository
  r("inTransaction", async (fn: () => Promise<unknown>) => fn());
  r("lockImport", async () => undefined);
  r("failStaleReading", async () => 0);
  r("findBookingsByHay", async () => []);
  r("insertReading", async (input: { orgId: string; haysRef: string; requestedBy: string | null; branchId: string | null }) => {
    const created = row({ ...input, status: "reading" });
    setRow(created);
    return created;
  });
  r("findOpenByHay", async () => null);
  r("findById", async (orgId: string, id: string) => {
    const found = h.store.get(id) as unknown as IsellBookingImportRow | undefined;
    return found && found.orgId === orgId ? { ...found } : null;
  });
  r("requesterName", async () => "Test Agent");
  r("markFailed", async (id: string, code: string) => setRow({ ...stored(id), status: "failed", problems: [code as never], reviewEnc: null }));
  r("markNeedsReview", async (id: string, input: { problems: string[]; reviewEnc: string; reviewExpiresAt: Date; snapshot: never }) => {
    setRow({ ...stored(id), status: "needs_review", problems: input.problems as never, reviewEnc: input.reviewEnc, reviewExpiresAt: input.reviewExpiresAt, snapshot: input.snapshot });
    return true;
  });
  r("updateProblems", async (id: string, problems: string[]) => {
    setRow({ ...stored(id), problems: problems as never });
    return true;
  });
  r("markCreated", async (id: string, input: { bookingId: string; clientId: string; snapshot: never }) => {
    setRow({ ...stored(id), status: "created", resultBookingId: input.bookingId, resultClientId: input.clientId, problems: [], reviewEnc: null, snapshot: input.snapshot });
    return true;
  });
  r("markCancelled", async (id: string) => setRow({ ...stored(id), status: "cancelled", reviewEnc: null }));
  r("purgeExpiredReviews", async () => 0);
  r("list", async () => []);
  r("countSince", async () => 0);
  r("expireReviewsFor", async () => 0);
  r("findEarlierBookingsByHay", async () => []);
  r("movePaymentsToBooking", async () => []);
  r("withReadLock", async (_org: string, work: () => Promise<unknown>) => ({ acquired: true, result: await work() }));
  r("activeHolidayTypes", async () => [
    { id: "ht-package", name: "Package Holiday" },
    { id: "ht-hotel", name: "Hotel Only" },
    { id: "ht-flight", name: "Flight Only" },
  ]);
  r("holidayTypeExists", async () => true);
  r("airportIdsByCode", async () => ({ LGW: "ap-lgw", PMI: "ap-pmi" }));
  r("airportExists", async () => true);
  r("findAccommodationId", async () => "acc-1");
  r("activeCountries", async () => [{ id: "c-1", name: "Testland" }, { id: "c-2", name: "Otherland" }]);
  r("activeDestinations", async () => [{ id: "d-1", name: "Test Region" }]);
  r("findResortsByName", async () => []);
  r("findResortIdUnderDestination", async () => null);
  r("findHotelIdUnderResort", async () => null);
  r("findRoomTypeIdByName", async (name: string) => (name.includes("Double") ? "room-1" : null));
  r("findLodgesByName", async () => []);
  r("hotTubShareForOperator", async () => ({ total: 0, hotTub: 0 }));
  r("findCruiseLineAndShip", async () => ({ cruiseLine: null, ship: null }));
  r("lodgeExists", async () => true);
  r("accommodationLocation", async () => ({ countryId: "c-1", destinationId: "d-1", resortId: "r-1" }));
  r("resortLocationByName", async () => null);
  r("accommodationExists", async () => true);
  r("findBoardBasisId", async () => "board-1");
  r("boardBasisExists", async () => true);
});

describe("start: the gates (nothing is read or written)", () => {
  it("refuses a homeworker, a referral agent and a social media manager", async () => {
    for (const roles of [["homeworker"], ["agent", "homeworker"], ["referral_agent"], ["social_media_manager"]] as const) {
      const s = scopeOf({ orgRole: roles[0], orgRoles: [...roles] });
      await expect(isellImportService.start(s, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(h.fakes.read).not.toHaveBeenCalled();
    expect(h.repo.insertReading).not.toHaveBeenCalled();
  });

  it("refuses an agent who is in no shop", async () => {
    await expect(isellImportService.start(scopeOf({ branchId: null }), "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("refuses a reference that is not a HAY", async () => {
    await expect(isellImportService.start(agent, "ABC-1", NOW)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("refuses when the agency's reader is not ready, with the reason", async () => {
    h.fakes.requestState.mockResolvedValue({ mode: "reader", block: { code: "ISELL_LOGIN_NEEDED", message: "Add your iSell login first" } });
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 403, code: "ISELL_IMPORT_READER_NOT_READY", message: "Add your iSell login first" });
    expect(h.fakes.read).not.toHaveBeenCalled();
  });

  it("a HAY already in Travana: 409 with the booking id when the caller can read it", async () => {
    h.repo.findBookingsByHay.mockResolvedValue([{ bookingId: "bk-9", branchId: "b2", branchName: "Shop Two" }]);
    h.fakes.bookingInScope.mockResolvedValue(true);
    const err = await isellImportService.start(agent, "hay 1000001", NOW).catch((e: unknown) => e as AppError);
    expect(err).toMatchObject({ statusCode: 409, code: "HAY_ALREADY_IN_TRAVANA", details: { bookingId: "bk-9" } });
    expect(h.fakes.read).not.toHaveBeenCalled();
  });

  it("a HAY in another shop the caller cannot read: only the shop name", async () => {
    h.repo.findBookingsByHay.mockResolvedValue([{ bookingId: "bk-9", branchId: "b2", branchName: "Shop Two" }]);
    const err = await isellImportService.start(agent, "HAY-1000001", NOW).catch((e: unknown) => e as AppError);
    expect(err).toMatchObject({ statusCode: 409, code: "HAY_ALREADY_IN_TRAVANA", message: "Already in Travana (Shop Two)", details: { shopName: "Shop Two" } });
    expect(JSON.stringify(err.details)).not.toContain("bk-9");
  });

  it("an open import of the same HAY is returned, not started twice", async () => {
    h.repo.insertReading.mockResolvedValue(null);
    h.repo.findOpenByHay.mockResolvedValue(row({ status: "reading" }));
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.isNew).toBe(false);
    expect(out.detail.status).toBe("reading");
    expect(h.fakes.read).not.toHaveBeenCalled();
  });

  it("an open import of someone the caller cannot see is a 409, not a leak", async () => {
    h.repo.insertReading.mockResolvedValue(null);
    h.repo.findOpenByHay.mockResolvedValue(row({ requestedBy: "someone-else", branchId: "b2" }));
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 409, code: "ISELL_IMPORT_IN_PROGRESS" });
  });
});

describe("start: reading iSell", () => {
  it("a booking iSell does not know ends as failed, nothing created", async () => {
    h.fakes.read.mockRejectedValue(new IsellReaderError("not_found"));
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.status).toBe("failed");
    expect(out.detail.problems[0].code).toBe("ISELL_BOOKING_NOT_FOUND");
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });

  it("maps reader errors to failure codes", () => {
    expect(failureCodeFor(new IsellReaderError("wrong_agency"))).toBe("ISELL_WRONG_AGENCY");
    expect(failureCodeFor(new IsellReaderError("timeout"))).toBe("ISELL_UNAVAILABLE");
    expect(failureCodeFor(new IsellReaderError("no_access"))).toBe("ISELL_NO_ACCESS");
    expect(failureCodeFor(new IsellReaderError("network"))).toBe("ISELL_UNAVAILABLE");
    expect(failureCodeFor(new IsellReaderError("site_changed"))).toBe("ISELL_READ_FAILED");
    expect(failureCodeFor(new Error("x"))).toBe("ISELL_READ_FAILED");
  });

  it("a booking cancelled in iSell is refused: failed, and NOTHING is written", async () => {
    h.fakes.read.mockResolvedValue({ overview: overviewOf("overview-cancelled.html"), read: { ...READ, bookingStatus: "Cancelled" } });
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.status).toBe("failed");
    expect(out.detail.problems[0]).toMatchObject({ code: "ISELL_BOOKING_CANCELLED" });
    for (const fake of ["createBooking", "createClient", "clientUpdate", "ensureLead", "createPassenger", "submitReceipts", "linkPassengers"]) expect(h.fakes[fake], fake).not.toHaveBeenCalled();
    expect(h.repo.markNeedsReview).not.toHaveBeenCalled();
  });
});

describe("start: a clear booking is created", () => {
  it("creates the client, deal, booking, passengers, due date and payments, then records the follow-ups, and sends NO customer message", async () => {
    const out = await isellImportService.start(agent, "hay-1000001", NOW);
    expect(out.detail).toMatchObject({ status: "created", bookingId: "bk-1", clientId: "client-new", problems: [] });
    expect(out.isNew).toBe(true);

    // client from the lead (a UK phone in its stored form)
    expect(h.fakes.createClient).toHaveBeenCalledWith(expect.objectContaining({ firstName: "Test", surename: "Customer", phoneNumber: "07700900001", email: "test.customer@example.test", DOB: "1985-02-01", title: "Mr" }), agent);
    // the deal is the requester's own
    expect(h.fakes.prepareDeal).toHaveBeenCalledWith({ client_id: "client-new", user_id: "u1" }, agent);
    // the booking: iSell Total Cost and Profit, nothing else
    const input = h.fakes.createBooking.mock.calls[0][0] as { bookingFields: Record<string, unknown>; outboundFlight: Record<string, unknown>; primaryAccommodation: Record<string, unknown> };
    expect(input.bookingFields).toMatchObject({ hays_ref: "HAY-1000001", supplier_ref: "7770001", sales_price: "2400.00", package_commission: "300.00", discounts: "0.00", service_charge: "0.00", holiday_type_id: "ht-package", main_tour_operator_id: "op-1", adult: 2, child: 1 });
    expect(input.outboundFlight).toMatchObject({ flight_number: "1001", departing_airport_id: "ap-lgw", arrival_airport_id: "ap-pmi" });
    expect(input.primaryAccommodation).toMatchObject({ accomodation_id: "acc-1", board_basis_id: "board-1", no_of_nights: 7 });
    // iSell's Booked On is the booking date
    expect(h.fakes.setCreatedAt).toHaveBeenCalledWith("bk-1", new Date("2026-03-05T00:00:00Z"));
    // the child, the passengers (saved on the client, linked to the booking), the due date and the receipts
    expect(h.fakes.childAges).toHaveBeenCalledWith("bk-1", "booking", [11]);
    expect(h.fakes.createPassenger).toHaveBeenCalledTimes(2);
    expect(h.fakes.linkPassengers).toHaveBeenCalledWith("bk-1", expect.arrayContaining(["lead-row"]));
    expect((h.fakes.linkPassengers.mock.calls[0][1] as string[]).length).toBe(3);
    expect(h.fakes.setDue).toHaveBeenCalledWith("org-1", "bk-1", "2027-07-12", false, "u1");
    expect(h.fakes.submitReceipts).toHaveBeenCalledWith("org-1", null, READ, NOW);
    // after the commit
    expect(h.fakes.syncChecklist).toHaveBeenCalledWith("bk-1");
    expect(h.fakes.vip).toHaveBeenCalledWith("client-new");
    expect(h.fakes.referral).toHaveBeenCalled();
    expect(h.fakes.history).toHaveBeenCalledWith("org-1", "bk-1", [{ kind: "created", what: "Created from iSell HAY-1000001", effect: null }], expect.objectContaining({ type: "staff" }));
    expect(h.fakes.activity).toHaveBeenCalledWith(agent, "isell.import.created", expect.objectContaining({ type: "booking", id: "bk-1" }), expect.anything());
    expect(h.fakes.sms).not.toHaveBeenCalled();
    // the row's snapshot holds no personal data
    const snap = JSON.stringify(stored().snapshot);
    for (const forbidden of ["Customer", "Spouse", "1985", "07700", "example.test"]) expect(snap).not.toContain(forbidden);
  });

  it("the whole creation runs in one transaction under the agency+HAY lock, duplicate re-check first", async () => {
    const order: string[] = [];
    h.repo.inTransaction.mockImplementation(async (fn: () => Promise<unknown>) => {
      order.push("begin");
      const out = await fn();
      order.push("commit");
      return out;
    });
    h.repo.lockImport.mockImplementation(async () => void order.push("lock"));
    h.repo.findBookingsByHay.mockImplementation(async () => {
      order.push("recheck");
      return [];
    });
    h.fakes.createBooking.mockImplementation(async () => {
      order.push("create");
      return { transaction: { id: "tx-1" }, booking: { id: "bk-1" } };
    });
    h.fakes.activity.mockImplementation(() => void order.push("activity"));
    await isellImportService.start(agent, "HAY-1000001", NOW);
    const begin = order.indexOf("begin");
    expect(order.slice(begin, begin + 4)).toEqual(["begin", "lock", "recheck", "create"]);
    expect(order.indexOf("commit")).toBeLessThan(order.indexOf("activity"));
  });

  it("one matching client in the requester's scope is used and only its BLANKS are filled", async () => {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1", phoneNumber: "07700911111", email: "", DOB: null, title: "Dr" })]);
    h.fakes.clientById.mockResolvedValue(clientRow({ id: "client-1", phoneNumber: "07700911111", email: "", DOB: null, title: "Dr" }));
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail).toMatchObject({ status: "created", clientId: "client-1" });
    expect(h.fakes.createClient).not.toHaveBeenCalled();
    // the existing phone and title are never overwritten; the empty email and date of birth are filled
    expect(h.fakes.clientUpdate).toHaveBeenCalledWith("client-1", { email: "test.customer@example.test", DOB: "1985-02-01" }, agent);
  });

  it("looks for the client only inside the requester's own scope", async () => {
    await isellImportService.start(agent, "HAY-1000001", NOW);
    for (const call of h.fakes.findMatches.mock.calls) expect(call[1]).toBe(agent);
  });

  it("an existing saved passenger is reused, not duplicated", async () => {
    h.fakes.findPassengers.mockResolvedValue([{ id: "old-1", isLead: false, firstName: "test", surname: "SPOUSE", dateOfBirth: "1986-04-03" }]);
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.fakes.createPassenger).toHaveBeenCalledTimes(1);
    expect(h.fakes.linkPassengers.mock.calls[0][1]).toContain("old-1");
  });

  it("the deal and booking are never created before the receipts are recorded: a refusal there fails the whole import", async () => {
    h.fakes.submitReceipts.mockResolvedValue({ kind: "unmatched" });
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).rejects.toBeInstanceOf(AppError);
    expect(h.repo.markCreated).not.toHaveBeenCalled();
    expect(stored().status).toBe("failed");
    expect(h.fakes.syncChecklist).not.toHaveBeenCalled();
    expect(h.fakes.activity).not.toHaveBeenCalledWith(expect.anything(), "isell.import.created", expect.anything(), expect.anything());
  });

  it("an error while creating closes the import as failed and nothing after the commit runs", async () => {
    h.fakes.createBooking.mockRejectedValue(new Error("db down"));
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).rejects.toThrow("db down");
    expect(stored().status).toBe("failed");
    expect(stored().problems).toEqual(["CREATE_FAILED"]);
    expect(h.fakes.vip).not.toHaveBeenCalled();
    expect(h.fakes.history).not.toHaveBeenCalled();
  });

  it("the HAY appearing in Travana between the checks is caught inside the lock", async () => {
    h.repo.findBookingsByHay.mockResolvedValueOnce([]).mockResolvedValueOnce([{ bookingId: "bk-9", branchId: "b2", branchName: "Shop Two" }]).mockResolvedValue([{ bookingId: "bk-9", branchId: "b2", branchName: "Shop Two" }]);
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 409, code: "HAY_ALREADY_IN_TRAVANA" });
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
    expect(h.fakes.createClient).not.toHaveBeenCalled();
  });

  it("a follow-up that fails never undoes the booking", async () => {
    h.fakes.vip.mockRejectedValue(new Error("vip down"));
    h.fakes.syncChecklist.mockRejectedValue(new Error("sync down"));
    h.fakes.history.mockRejectedValue(new Error("history down"));
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.status).toBe("created");
  });
});

describe("start: what is unclear stops at the check screen", () => {
  it("several matching clients: needs_review with the candidates sealed, nothing created", async () => {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1" }), clientRow({ id: "client-2", firstName: "Other" })]);
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.status).toBe("needs_review");
    expect(out.detail.problems.map((p) => p.code)).toEqual(["CLIENT_MATCH_MULTIPLE"]);
    expect(out.detail.review?.clientCandidates.map((c) => c.id)).toEqual(["client-1", "client-2"]);
    expect(out.detail.reviewExpiresAt).toBe(new Date(NOW.getTime() + 7 * 86_400_000).toISOString());
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
    expect(h.fakes.createClient).not.toHaveBeenCalled();
    // the personal data sits sealed; the snapshot and the list view hold none
    expect(stored().reviewEnc?.startsWith("sealed:")).toBe(true);
    expect(stored().reviewEnc).not.toContain("Customer");
    expect(JSON.stringify(stored().snapshot)).not.toContain("Customer");
  });

  it("a lead with no phone (new client), an unlinked operator, an unknown hotel and airport are all listed", async () => {
    h.fakes.read.mockResolvedValue({ overview: overviewOf("overview-no-lead-phone.html"), read: READ });
    h.fakes.findOperator.mockResolvedValue(null);
    h.repo.findAccommodationId.mockResolvedValue(null);
    h.repo.airportIdsByCode.mockResolvedValue({});
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.status).toBe("needs_review");
    expect(out.detail.problems.map((p) => p.code)).toEqual(expect.arrayContaining(["LEAD_PHONE_MISSING", "TOUR_OPERATOR_UNKNOWN", "ACCOMMODATION_UNKNOWN"]));
    expect(out.detail.review?.unmatched.tourOperator).toBe("Test Beds");
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });

  it("an element the parser could not read goes to the AI as redacted text only; the AI's answer always needs a check", async () => {
    h.fakes.read.mockResolvedValue({ overview: overviewOf("overview-unknown-element.html"), read: READ });
    h.fakes.ai.mockResolvedValue({ kind: "other", typeLabel: null, title: null, supplier: "Test Cruise Line", supplierReference: null, operatorReference: "9990001", pax: 3, nettPence: null, grossPence: 80000, fromDate: null, hotelName: null, resort: null, nights: 7, roomType: null, boardBasis: null, transfersIncluded: null, description: null, flights: [], fromAi: true });
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.fakes.ai).toHaveBeenCalledTimes(1);
    const sent = String(h.fakes.ai.mock.calls[0][0]);
    for (const forbidden of ["Customer", "Spouse", "Child", "01/02/1985", "07700", "example.test"]) expect(sent).not.toContain(forbidden);
    expect(h.fakes.ai.mock.calls[0][1]).toEqual({ orgId: "org-1", userId: "u1" });
    expect(out.detail.status).toBe("needs_review");
    expect(out.detail.problems.map((p) => p.code)).toEqual(["ELEMENT_FROM_AI"]);
  });

  it("an element the AI could not read either stays unread and needs a check", async () => {
    h.fakes.read.mockResolvedValue({ overview: overviewOf("overview-unknown-element.html"), read: READ });
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.problems.map((p) => p.code)).toEqual(["ELEMENT_NOT_READ"]);
    expect(out.detail.review?.elementNotes[0].kind).toBe("unread");
  });

  it("a clean booking never calls the AI", async () => {
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.fakes.ai).not.toHaveBeenCalled();
  });
});

describe("resolve", () => {
  async function stopAtReview(): Promise<void> {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1" }), clientRow({ id: "client-2" })]);
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(stored().status).toBe("needs_review");
    h.fakes.createBooking.mockClear();
  }

  it("creates the booking with the staff's choice of client", async () => {
    await stopAtReview();
    const out = await isellImportService.resolve(agent, "imp-1", { clientId: "client-2" }, NOW);
    expect(out).toMatchObject({ status: "created", bookingId: "bk-1", clientId: "client-2", review: null });
    expect(h.fakes.createClient).not.toHaveBeenCalled();
    expect(h.fakes.createBooking).toHaveBeenCalledTimes(1);
    expect(stored().reviewEnc).toBeNull();
  });

  it("can create a new client instead", async () => {
    await stopAtReview();
    const out = await isellImportService.resolve(agent, "imp-1", { createClient: true }, NOW);
    expect(out.status).toBe("created");
    expect(h.fakes.createClient).toHaveBeenCalledTimes(1);
  });

  it("an answer that leaves a question open is a 400, keeps the sealed data and refreshes the list of questions", async () => {
    await stopAtReview();
    const sealed = stored().reviewEnc;
    const err = await isellImportService.resolve(agent, "imp-1", {}, NOW).catch((e: unknown) => e as AppError);
    expect(err).toMatchObject({ statusCode: 400, code: "ISELL_IMPORT_STILL_OPEN" });
    expect(stored().status).toBe("needs_review");
    expect(stored().reviewEnc).toBe(sealed);
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });

  it("a client the caller cannot see is refused", async () => {
    await stopAtReview();
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-other-shop" }, NOW)).rejects.toMatchObject({ statusCode: 404 });
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });

  it("picks that are not in the catalogue are refused (nothing is ever created from them)", async () => {
    await stopAtReview();
    h.repo.accommodationExists.mockResolvedValue(false);
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-1", accommodationId: "11111111-1111-1111-1111-111111111111" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    h.repo.accommodationExists.mockResolvedValue(true);
    h.repo.airportExists.mockResolvedValue(false);
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-1", airportIds: { LGW: "11111111-1111-1111-1111-111111111111" } }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-1", leadPhone: "123" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });

  it("a second resolve of a created import is refused, and two racing resolves create once", async () => {
    await stopAtReview();
    await isellImportService.resolve(agent, "imp-1", { clientId: "client-1" }, NOW);
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-1" }, NOW)).rejects.toMatchObject({ statusCode: 409, code: "ISELL_IMPORT_NOT_OPEN" });
    expect(h.fakes.createBooking).toHaveBeenCalledTimes(1);
  });

  it("a stale read inside the lock (another resolve won) is refused without creating", async () => {
    await stopAtReview();
    const original = h.repo.findById.getMockImplementation() as (orgId: string, id: string, forUpdate?: boolean) => Promise<IsellBookingImportRow | null>;
    h.repo.findById.mockImplementation(async (orgId: string, id: string, forUpdate?: boolean) => {
      const found = await original(orgId, id);
      // the locked re-read sees the import already finished by someone else
      return found && forUpdate ? { ...found, status: "created" } : found;
    });
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-1" }, NOW)).rejects.toMatchObject({ code: "ISELL_IMPORT_NOT_OPEN" });
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
    expect(h.fakes.createClient).not.toHaveBeenCalled();
  });

  it("an expired hold is 410 and the data cannot be opened", async () => {
    await stopAtReview();
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-1" }, new Date(NOW.getTime() + 8 * 86_400_000))).rejects.toMatchObject({ statusCode: 410, code: "ISELL_IMPORT_REVIEW_EXPIRED" });
  });

  it("an import that is not waiting for a check is 409", async () => {
    setRow(row({ status: "created" }));
    await expect(isellImportService.resolve(agent, "imp-1", {}, NOW)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("a failure while creating keeps the check so the staff can try again", async () => {
    await stopAtReview();
    h.fakes.createBooking.mockRejectedValue(new Error("db down"));
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-1" }, NOW)).rejects.toThrow("db down");
    expect(stored().status).toBe("needs_review");
    expect(stored().reviewEnc).toBeTruthy();
  });
});

describe("tenancy and visibility", () => {
  it("an import of another agency is a 404 for get, resolve and cancel", async () => {
    setRow(row({ orgId: "org-2" }));
    for (const call of [() => isellImportService.get(agent, "imp-1", NOW), () => isellImportService.resolve(agent, "imp-1", {}, NOW), () => isellImportService.cancel(agent, "imp-1")]) {
      await expect(call()).rejects.toMatchObject({ statusCode: 404 });
    }
  });

  it("an agent sees only their own, a shop manager their shop's, an admin everything", async () => {
    setRow(row({ requestedBy: "u2", branchId: "b1" }));
    await expect(isellImportService.get(agent, "imp-1", NOW)).rejects.toMatchObject({ statusCode: 404 });
    await expect(isellImportService.get(manager, "imp-1", NOW)).resolves.toMatchObject({ id: "imp-1" });
    setRow(row({ requestedBy: "u2", branchId: "b2" }));
    await expect(isellImportService.get(manager, "imp-1", NOW)).rejects.toMatchObject({ statusCode: 404 });
    await expect(isellImportService.get(admin, "imp-1", NOW)).resolves.toMatchObject({ id: "imp-1" });
  });

  it("the list is filtered by role", async () => {
    await isellImportService.list(agent, NOW);
    await isellImportService.list(manager, NOW);
    await isellImportService.list(admin, NOW);
    const filters = h.repo.list.mock.calls.map((c) => c[1]);
    expect(filters).toEqual([{ requestedBy: "u1" }, { branchId: "b1" }, {}]);
    // only the last 30 days
    expect((h.repo.list.mock.calls[0][2] as Date).toISOString()).toBe(new Date(NOW.getTime() - 30 * 86_400_000).toISOString());
  });

  it("a read of an expired hold clears it first", async () => {
    setRow(row({ status: "needs_review", reviewEnc: "sealed:e30=", reviewExpiresAt: new Date(NOW.getTime() - 1000) }));
    await isellImportService.get(agent, "imp-1", NOW);
    expect(h.repo.purgeExpiredReviews).toHaveBeenCalledWith(NOW);
  });
});

describe("cancel", () => {
  it("cancels a check and deletes its data", async () => {
    setRow(row({ status: "needs_review", reviewEnc: "sealed:e30=", reviewExpiresAt: new Date(NOW.getTime() + 1000) }));
    const out = await isellImportService.cancel(agent, "imp-1");
    expect(out.status).toBe("cancelled");
    expect(stored().reviewEnc).toBeNull();
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });
  it("only a check that is waiting can be cancelled", async () => {
    setRow(row({ status: "created" }));
    await expect(isellImportService.cancel(agent, "imp-1")).rejects.toMatchObject({ statusCode: 409 });
  });
  it("homeworkers cannot cancel", async () => {
    setRow(row({ status: "needs_review" }));
    await expect(isellImportService.cancel(scopeOf({ orgRole: "homeworker", orgRoles: ["homeworker"] }), "imp-1")).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("purgeExpired", () => {
  it("delegates to the repository", async () => {
    h.repo.purgeExpiredReviews.mockResolvedValue(3);
    expect(await isellImportService.purgeExpired(NOW)).toBe(3);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Review fixes
// ---------------------------------------------------------------------------------------------------------------------------

import { resetReaderGuard } from "./isell-import.reader-guard";

beforeEach(() => resetReaderGuard());

describe("the booking belongs to the agent who typed the HAY", () => {
  async function agentStopsAtReview(): Promise<void> {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1" }), clientRow({ id: "client-2" })]);
    await isellImportService.start(agent, "HAY-1000001", NOW);
    h.fakes.createBooking.mockClear();
    h.fakes.findMatches.mockClear();
    h.fakes.prepareDeal.mockClear();
  }

  it("a manager or admin who presses create does NOT become the owner: the deal, the matching and the new client use the agent's scope", async () => {
    for (const caller of [manager, admin]) {
      h.store.clear();
      await agentStopsAtReview();
      await isellImportService.resolve(caller, "imp-1", { createClient: true }, NOW);
      const [, scopeUsed] = h.fakes.prepareDeal.mock.calls.at(-1) as [{ user_id: string }, Scope];
      expect(h.fakes.prepareDeal.mock.calls.at(-1)?.[0]).toMatchObject({ user_id: "u1" });
      expect(scopeUsed).toMatchObject({ userId: "u1", orgRole: "agent", branchId: "b1" });
      // the client is created in the requester's scope too, and matching ran in it
      expect((h.fakes.createClient.mock.calls.at(-1) as [unknown, Scope])[1].userId).toBe("u1");
      for (const call of h.fakes.findMatches.mock.calls) expect((call[1] as Scope).userId).toBe("u1");
      // the activity is attributed to the person who pressed the button
      expect(h.fakes.activity).toHaveBeenCalledWith(caller, "isell.import.created", expect.anything(), expect.anything());
    }
  });

  it("when the agent has left the agency or lost the role, the import cannot be created in their name", async () => {
    await agentStopsAtReview();
    h.fakes.memberContext.mockResolvedValue(null);
    await expect(isellImportService.resolve(admin, "imp-1", { createClient: true }, NOW)).rejects.toMatchObject({ statusCode: 409, code: "ISELL_IMPORT_NOT_OPEN" });
    h.fakes.memberContext.mockResolvedValue({ branchId: "b1", orgRole: "homeworker", branchType: "homeworker", ownerUserId: "u1" });
    await expect(isellImportService.resolve(admin, "imp-1", { createClient: true }, NOW)).rejects.toMatchObject({ statusCode: 409 });
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });
});

describe("resolve reads iSell again", () => {
  async function review(): Promise<void> {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1" }), clientRow({ id: "client-2" })]);
    await isellImportService.start(agent, "HAY-1000001", NOW);
  }

  it("takes a fresh overview and receipts (only the staff's choices are kept) and records the fresh receipts", async () => {
    await review();
    const fresh: IsellBookingRead = { ...READ, receipts: [...READ.receipts, { id: "20000002", date: "2026-06-01", method: "Visa Debit", totalPence: 10000, cardFeePence: 0, unapportionedPence: 10000 }] };
    h.fakes.read.mockResolvedValue({ overview: overviewOf(), read: fresh });
    const later = new Date(NOW.getTime() + 3 * 86_400_000);
    await isellImportService.resolve(agent, "imp-1", { clientId: "client-2" }, later);
    expect(h.fakes.read).toHaveBeenCalledTimes(2);
    expect(h.fakes.submitReceipts).toHaveBeenCalledWith("org-1", null, fresh, later);
  });

  it("a booking cancelled in iSell since the check is refused: failed, nothing created", async () => {
    await review();
    h.fakes.read.mockResolvedValue({ overview: overviewOf("overview-cancelled.html"), read: { ...READ, bookingStatus: "Cancelled" } });
    const out = await isellImportService.resolve(agent, "imp-1", { clientId: "client-2" }, NOW);
    expect(out.status).toBe("failed");
    expect(out.problems[0].code).toBe("ISELL_BOOKING_CANCELLED");
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });

  it("when iSell cannot be read the check is kept for another try", async () => {
    await review();
    h.fakes.read.mockRejectedValue(new IsellReaderError("timeout"));
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-2" }, NOW)).rejects.toMatchObject({ statusCode: 503 });
    expect(stored().status).toBe("needs_review");
    expect(stored().reviewEnc).toBeTruthy();
  });

  it("a paused agency is refused before anything is read", async () => {
    await review();
    h.fakes.read.mockClear();
    h.fakes.requestState.mockResolvedValue({ mode: "reader", block: { code: "ISELL_PLATFORM_PAUSED", message: "iSell is paused" } });
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-2" }, NOW)).rejects.toMatchObject({ statusCode: 403 });
    expect(h.fakes.read).not.toHaveBeenCalled();
  });
});

describe("lockout safety", () => {
  it.each([
    ["bad_login", "bad_login"],
    ["locked", "locked"],
    ["captcha", "captcha"],
    ["needs_mfa", "needs_mfa"],
    ["credentials_unreadable", "bad_login"],
  ] as const)("a %s error pauses the agency (reason %s) and the import ends as failed", async (code, reason) => {
    h.fakes.read.mockRejectedValue(new IsellReaderError(code));
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.status).toBe("failed");
    expect(h.fakes.pause).toHaveBeenCalledWith("org-1", reason, { kind: "reader", userId: null });
    expect(h.fakes.noteError).toHaveBeenCalledWith("org-1", expect.objectContaining({ lastErrorCode: code }));
  });

  it("a later import is refused with the pause message instead of logging in again", async () => {
    h.fakes.read.mockRejectedValue(new IsellReaderError("bad_login"));
    await isellImportService.start(agent, "HAY-1000001", NOW);
    h.fakes.read.mockClear();
    h.fakes.requestState.mockResolvedValue({ mode: "reader", block: { code: "ISELL_PLATFORM_PAUSED", message: "iSell checks are paused: the login was refused" } });
    await expect(isellImportService.start(agent, "HAY-1000002", NOW)).rejects.toMatchObject({ statusCode: 403, message: "iSell checks are paused: the login was refused" });
    expect(h.fakes.read).not.toHaveBeenCalled();
  });

  it("a rate limit from iSell leaves the agency alone for 10 minutes", async () => {
    h.fakes.read.mockRejectedValue(new IsellReaderError("rate_limited"));
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.fakes.pause).not.toHaveBeenCalled();
    h.fakes.read.mockClear();
    await expect(isellImportService.start(agent, "HAY-1000002", new Date(NOW.getTime() + 60_000))).rejects.toMatchObject({ statusCode: 429, code: "ISELL_IMPORT_BUSY" });
    expect(h.fakes.read).not.toHaveBeenCalled();
    // after the back-off the agency is read again
    h.fakes.read.mockResolvedValue({ overview: overviewOf(), read: READ });
    const out = await isellImportService.start(agent, "HAY-1000001", new Date(NOW.getTime() + 11 * 60_000));
    expect(out.detail.status).toBe("created");
  });

  it("a network or timeout error or a not-found does not pause anything", async () => {
    for (const code of ["timeout", "network", "http_5xx", "not_found", "wrong_booking"] as const) {
      h.store.clear();
      h.fakes.read.mockRejectedValue(new IsellReaderError(code));
      await isellImportService.start(agent, "HAY-1000001", NOW);
    }
    expect(h.fakes.pause).not.toHaveBeenCalled();
  });

  it("a changed page after a good login is this booking's problem; a changed login page pauses", async () => {
    const onPage = new IsellReaderError("site_changed");
    onPage.phase = "page";
    h.fakes.read.mockRejectedValue(onPage);
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.fakes.pause).not.toHaveBeenCalled();
    h.store.clear();
    h.fakes.read.mockRejectedValue(new IsellReaderError("site_changed"));
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.fakes.pause).toHaveBeenCalledWith("org-1", "site_changed", expect.anything());
  });

  it("iSell is read under the agency's read lock; when it is held too long the answer is 'busy' and nothing is read", async () => {
    h.repo.withReadLock.mockResolvedValue({ acquired: false });
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 429, code: "ISELL_IMPORT_BUSY", message: "iSell is busy, try again in a moment." });
    expect(h.fakes.read).not.toHaveBeenCalled();
    expect(stored().status).toBe("failed");
    expect(stored().problems).toEqual(["ISELL_BUSY"]);
  });

  it("the lock is taken for the agency being read", async () => {
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.repo.withReadLock).toHaveBeenCalledWith("org-1", expect.any(Function));
  });

  it("at most 20 imports per agency in 10 minutes", async () => {
    h.repo.countSince.mockResolvedValue(20);
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 429, code: "ISELL_IMPORT_RATE_LIMITED" });
    expect(h.repo.insertReading).not.toHaveBeenCalled();
    expect(h.fakes.read).not.toHaveBeenCalled();
    expect((h.repo.countSince.mock.calls[0][1] as Date).toISOString()).toBe(new Date(NOW.getTime() - 10 * 60_000).toISOString());
    h.repo.countSince.mockResolvedValue(19);
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).resolves.toBeDefined();
  });
});

describe("picks and matching", () => {
  it("a tour operator the agency has not linked is refused (400 Tour operator not found)", async () => {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1" }), clientRow({ id: "client-2" })]);
    await isellImportService.start(agent, "HAY-1000001", NOW);
    h.fakes.assertLinked.mockRejectedValue(new Error("not in list"));
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-1", tourOperatorId: "11111111-1111-1111-1111-111111111111" }, NOW)).rejects.toMatchObject({ statusCode: 400, message: "Tour operator not found" });
    expect(h.fakes.assertLinked).toHaveBeenCalledWith({ orgId: "org-1" }, ["11111111-1111-1111-1111-111111111111"]);
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });

  it("the operator is matched by EXACT name only: a near miss from the contains-lookup is left for the staff", async () => {
    h.fakes.findOperator.mockResolvedValue({ id: "op-9", name: "Test Operator Holidays Plus" });
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.problems.map((p) => p.code)).toEqual(["TOUR_OPERATOR_UNKNOWN"]);
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });

  it("legal suffixes and case are ignored on both sides of the exact match", async () => {
    h.fakes.findOperator.mockResolvedValue({ id: "op-1", name: "TEST OPERATOR HOLIDAYS LTD" });
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.status).toBe("created");
  });

  it("an email-only candidate with a different surname is suggested, never attached", async () => {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1", surename: "Smith", phoneNumber: "07700933333" })]);
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.status).toBe("needs_review");
    expect(out.detail.problems.map((p) => p.code)).toEqual(["CLIENT_MATCH_CHECK"]);
    expect(out.detail.review?.clientCandidates.map((c) => c.id)).toEqual(["client-1"]);
    expect(h.fakes.clientUpdate).not.toHaveBeenCalled();
  });

  it("same surname (case and accents ignored) attaches; email AND phone both matching attaches even with another surname", async () => {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1", surename: "CUSTÓMER" })]);
    expect((await isellImportService.start(agent, "HAY-1000001", NOW)).detail.status).toBe("created");
    h.store.clear();
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1", surename: "Smith", phoneNumber: "07700900001", email: "TEST.CUSTOMER@example.test" })]);
    expect((await isellImportService.start(agent, "HAY-1000001", NOW)).detail.status).toBe("created");
  });

  it("the staff can settle a suggested client either way", async () => {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1", surename: "Smith", phoneNumber: "07700933333" })]);
    await isellImportService.start(agent, "HAY-1000001", NOW);
    const out = await isellImportService.resolve(agent, "imp-1", { clientId: "client-1" }, NOW);
    expect(out).toMatchObject({ status: "created", clientId: "client-1" });
  });

  it("probes with the exact-email lookup and prefers the mobile over the landline", async () => {
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.fakes.findMatches).toHaveBeenCalledTimes(1);
    expect(h.fakes.findMatches.mock.calls[0][0]).toEqual({ phone: "07700 900001", email: "test.customer@example.test" });
  });

  it("a merged or deleted client cannot be picked", async () => {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1" }), clientRow({ id: "client-2" })]);
    await isellImportService.start(agent, "HAY-1000001", NOW);
    h.fakes.clientById.mockResolvedValue(clientRow({ id: "client-2", status: "merged" }));
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-2" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    h.fakes.clientById.mockResolvedValue(clientRow({ id: "client-2", deletedAt: new Date() }));
    await expect(isellImportService.resolve(agent, "imp-1", { clientId: "client-2" }, NOW)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });

  it("a client that turns out merged inside the transaction stops the creation", async () => {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1" })]);
    h.fakes.clientById.mockResolvedValueOnce(clientRow({ id: "client-1", status: "merged" }));
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 400 });
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });

  it("filling an existing client's date of birth or title re-syncs its checklists after the commit; a phone or email alone does not", async () => {
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1", DOB: null })]);
    h.fakes.clientById.mockResolvedValue(clientRow({ id: "client-1", DOB: null }));
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.fakes.syncClient).toHaveBeenCalledWith("client-1", expect.objectContaining({ type: "staff" }));
    h.store.clear();
    h.fakes.syncClient.mockClear();
    h.fakes.clientById.mockResolvedValue(clientRow({ id: "client-1", email: "" }));
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.fakes.syncClient).not.toHaveBeenCalled();
  });
});

describe("housekeeping and guards on the import row", () => {
  it("an expired check for this HAY is cleared before a new import starts", async () => {
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.repo.expireReviewsFor).toHaveBeenCalledWith("org-1", "HAY-1000001", NOW);
    const order = [h.repo.expireReviewsFor.mock.invocationCallOrder[0], h.repo.insertReading.mock.invocationCallOrder[0]];
    expect(order[0]).toBeLessThan(order[1]);
  });

  it("an agent without a user id sees an empty list (the filter fails closed)", async () => {
    await expect(isellImportService.list(scopeOf({ userId: null }), NOW)).resolves.toEqual([]);
    expect(h.repo.list).not.toHaveBeenCalled();
  });

  it("when the row was changed by someone else the creation or the check is refused", async () => {
    h.repo.markCreated.mockResolvedValue(false);
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ code: "ISELL_IMPORT_NOT_OPEN" });
    h.store.clear();
    h.repo.markNeedsReview.mockResolvedValue(false);
    h.fakes.findMatches.mockResolvedValue([clientRow({ id: "client-1" }), clientRow({ id: "client-2" })]);
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ code: "ISELL_IMPORT_NOT_OPEN" });
  });

  it("the booking's date is set through the booking repository", async () => {
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.fakes.setCreatedAt).toHaveBeenCalledWith("bk-1", new Date("2026-03-05T00:00:00Z"));
  });
});

describe("re-import of a HAY whose earlier booking is no longer live", () => {
  it("the receipt payments of the earlier booking move to the new one before the receipts are reconciled, with an amounts-only log", async () => {
    const order: string[] = [];
    h.repo.findEarlierBookingsByHay.mockResolvedValue([{ bookingId: "old-1", branchId: "b1", branchName: "Shop A" }]);
    h.repo.movePaymentsToBooking.mockImplementation(async () => {
      order.push("move");
      return [{ paymentId: "pay-1", fromBookingId: "old-1", amount: "1500.00" }];
    });
    h.fakes.submitReceipts.mockImplementation(async () => {
      order.push("reconcile");
      return { kind: "stored", result: { status: "created", checkId: "chk-1", bookingId: "bk-1", serverFlags: [] }, created: 0, linked: 0, replaced: 0 };
    });
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.status).toBe("created");
    expect(h.repo.movePaymentsToBooking).toHaveBeenCalledWith("org-1", ["old-1"], "bk-1", ["20000001"]);
    expect(order).toEqual(["move", "reconcile"]);
    const moved = h.fakes.activity.mock.calls.find((c) => c[1] === "isell.payment.moved");
    expect(moved?.[3]).toMatchObject({ metadata: { amountPence: 150000, fromBookingId: "old-1", toBookingId: "bk-1" } });
    expect(JSON.stringify(moved)).not.toContain("Customer");
  });

  it("nothing moves when there is no earlier booking", async () => {
    await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(h.repo.movePaymentsToBooking).toHaveBeenCalledWith("org-1", [], "bk-1", ["20000001"]);
    expect(h.fakes.activity).not.toHaveBeenCalledWith(expect.anything(), "isell.payment.moved", expect.anything(), expect.anything());
  });

  it("only a LIVE booking blocks: the duplicate check asks for live ones, the earlier ones are looked up separately", async () => {
    h.repo.findBookingsByHay.mockResolvedValue([]);
    h.repo.findEarlierBookingsByHay.mockResolvedValue([{ bookingId: "old-1", branchId: null, branchName: null }]);
    await expect(isellImportService.start(agent, "HAY-1000001", NOW)).resolves.toMatchObject({ detail: { status: "created" } });
  });
});

describe("preview (Fill from iSell): read only", () => {
  const writers = ["insertReading", "markFailed", "markNeedsReview", "markCreated", "inTransaction", "movePaymentsToBooking"] as const;
  const nothingWritten = (): void => {
    for (const name of writers) expect(h.repo[name], name).not.toHaveBeenCalled();
    for (const name of ["createBooking", "createClient", "clientUpdate", "submitReceipts", "prepareDeal", "sms"]) expect(h.fakes[name], name).not.toHaveBeenCalled();
  };

  it("returns the form values, nothing unresolved, the payments note, and writes nothing", async () => {
    const out = await isellImportService.preview(agent, "hay 1000001", NOW);
    expect(out).toMatchObject({ hayRef: "HAY-1000001", isellBookingId: "10000001", status: expect.any(String), alreadyInTravana: null, unresolved: [], notes: ["Payments will be added from iSell after you save."] });
    expect(out.form).toMatchObject({ haysRef: "HAY-1000001", packageType: "ht-package", tourOperatorId: "op-1", accommodationId: "acc-1", boardBasisId: "board-1", price: 2400, commission: 300, outboundDepartAirportId: "ap-lgw" });
    expect(h.fakes.read).toHaveBeenCalledWith("org-1", "HAY-1000001");
    nothingWritten();
  });

  it("never returns a passenger name, date of birth or contact detail", async () => {
    const text = JSON.stringify(await isellImportService.preview(agent, "HAY-1000001", NOW));
    for (const forbidden of ["Customer", "Spouse", "1985", "07700", "example.test"]) expect(text).not.toContain(forbidden);
  });

  it("takes the read lease and uses the reader guard (a busy agency is refused)", async () => {
    h.repo.withReadLock.mockResolvedValue({ acquired: false });
    await expect(isellImportService.preview(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 429, code: "ISELL_IMPORT_BUSY" });
    expect(h.repo.withReadLock).toHaveBeenCalledWith("org-1", expect.any(Function));
    expect(h.fakes.read).not.toHaveBeenCalled();
  });

  it("refuses roles that may not import, a bad HAY, and a reader that is not ready (409 with its message)", async () => {
    await expect(isellImportService.preview(scopeOf({ orgRole: "referral_agent", orgRoles: ["referral_agent"] }), "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 403 });
    await expect(isellImportService.preview(agent, "ABC-1", NOW)).rejects.toMatchObject({ statusCode: 400 });
    h.fakes.requestState.mockResolvedValue({ mode: "reader", block: { code: "ISELL_PLATFORM_PAUSED", message: "iSell checks are paused" } });
    await expect(isellImportService.preview(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 409, code: "ISELL_IMPORT_READER_NOT_READY", message: "iSell checks are paused" });
    expect(h.fakes.read).not.toHaveBeenCalled();
  });

  it("allows 20 reads per agency per 10 minutes, then refuses", async () => {
    for (let i = 0; i < 20; i += 1) await isellImportService.preview(agent, "HAY-1000001", NOW);
    await expect(isellImportService.preview(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 429, code: "ISELL_IMPORT_RATE_LIMITED" });
    await expect(isellImportService.preview(agent, "HAY-1000001", new Date(NOW.getTime() + 11 * 60_000))).resolves.toMatchObject({ hayRef: "HAY-1000001" });
  });

  it("refuses a cancelled iSell booking with 409 ISELL_BOOKING_CANCELLED", async () => {
    h.fakes.read.mockResolvedValue({ overview: overviewOf("overview-cancelled.html"), read: { ...READ, bookingStatus: "Cancelled" } });
    await expect(isellImportService.preview(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 409, code: "ISELL_BOOKING_CANCELLED" });
    nothingWritten();
  });

  it.each([
    ["not_found", 404, "ISELL_BOOKING_NOT_FOUND"],
    ["no_access", 409, "ISELL_NO_ACCESS"],
    ["wrong_agency", 409, "ISELL_WRONG_AGENCY"],
    ["timeout", 503, "ISELL_UNAVAILABLE"],
    ["site_changed", 502, "ISELL_READ_FAILED"],
  ] as const)("a %s read error answers %i with the import message (%s)", async (reader, status, code) => {
    h.fakes.read.mockRejectedValue(new IsellReaderError(reader));
    await expect(isellImportService.preview(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: status, code });
    nothingWritten();
  });

  it("no_access says the login may not open this booking", async () => {
    h.fakes.read.mockRejectedValue(new IsellReaderError("no_access"));
    await expect(isellImportService.preview(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ message: "iSell says your login may not open this booking. It may belong to another branch or agency." });
  });

  it("a login problem pauses the agency exactly like an import does", async () => {
    h.fakes.read.mockRejectedValue(new IsellReaderError("bad_login"));
    await expect(isellImportService.preview(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ code: "ISELL_READ_FAILED" });
    expect(h.fakes.pause).toHaveBeenCalledWith("org-1", "bad_login", { kind: "reader", userId: null });
  });

  it("a rate limit from iSell leaves the agency alone for 10 minutes", async () => {
    h.fakes.read.mockRejectedValue(new IsellReaderError("rate_limited"));
    await expect(isellImportService.preview(agent, "HAY-1000001", NOW)).rejects.toMatchObject({ statusCode: 503 });
    h.fakes.read.mockClear();
    await expect(isellImportService.preview(agent, "HAY-1000001", new Date(NOW.getTime() + 60_000))).rejects.toMatchObject({ statusCode: 429, code: "ISELL_IMPORT_BUSY" });
    expect(h.fakes.read).not.toHaveBeenCalled();
  });

  it("reports a HAY already in Travana (a link when the caller can open it, only the shop otherwise) without refusing", async () => {
    h.repo.findBookingsByHay.mockResolvedValue([{ bookingId: "bk-9", branchId: "b2", branchName: "Shop Two" }]);
    h.fakes.bookingInScope.mockResolvedValue(true);
    expect((await isellImportService.preview(agent, "HAY-1000001", NOW)).alreadyInTravana).toEqual({ bookingId: "bk-9" });
    h.fakes.bookingInScope.mockResolvedValue(false);
    expect((await isellImportService.preview(agent, "HAY-1000001", NOW)).alreadyInTravana).toEqual({ shopName: "Shop Two" });
  });

  it("lists what is not matched for the staff to pick, and does not create anything", async () => {
    h.fakes.findOperator.mockResolvedValue(null);
    h.repo.findAccommodationId.mockResolvedValue(null);
    h.repo.airportIdsByCode.mockResolvedValue({ LGW: "ap-lgw" });
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(out.unresolved.map((u) => u.field)).toEqual(expect.arrayContaining(["tourOperatorId", "accommodationId", "outboundArriveAirportId"]));
    expect(out.form.tourOperatorId).toBeUndefined();
    nothingWritten();
  });

  it("sends only redacted unknown-element text to the AI, and flags what it read", async () => {
    const [first] = overviewOf().elements;
    if (first.kind === "unknown") throw new Error("readable");
    h.fakes.read.mockResolvedValue({ overview: { ...overviewOf(), elements: [...overviewOf().elements, { kind: "unknown", text: "redacted text" }] }, read: READ });
    h.fakes.ai.mockResolvedValue({ ...first, fromAi: true });
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(h.fakes.ai).toHaveBeenCalledWith("redacted text", { orgId: "org-1", userId: "u1" });
    expect(out.unresolved).toContainEqual(expect.objectContaining({ field: "elements", problemCode: "ELEMENT_FROM_AI" }));
  });
});

describe("preview: the tour operator (remembered pick, then exact name, then the staff pick)", () => {
  it("uses a remembered pick first, looked up by the normalised supplier name, and skips the name match", async () => {
    h.fakes.aliasByKey.mockResolvedValue({ tourOperatorId: "op-remembered" });
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(h.fakes.aliasByKey).toHaveBeenCalledWith("org-1", expect.stringMatching(/^[a-z0-9 .&'-]+$/));
    expect(out.form.tourOperatorId).toBe("op-remembered");
    expect(h.fakes.findOperator).not.toHaveBeenCalled();
    expect(out.unresolved.map((u) => u.field)).not.toContain("tourOperatorId");
  });
  it("ignores a remembered pick whose operator is no longer linked, and falls back to the exact name match", async () => {
    h.fakes.aliasByKey.mockResolvedValue({ tourOperatorId: "op-gone" });
    h.fakes.isLinked.mockResolvedValue(false);
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(out.form.tourOperatorId).toBe("op-1");
  });
  it("nothing remembered and no exact match: unresolved with the iSell text and the remember-it message", async () => {
    h.fakes.findOperator.mockResolvedValue(null);
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    const item = out.unresolved.find((u) => u.field === "tourOperatorId");
    expect(item).toMatchObject({ problemCode: "TOUR_OPERATOR_UNKNOWN", message: "Pick the operator once — Travana will remember it for next time.", isellValue: expect.any(String) });
    expect(out.form.tourOperatorId).toBeUndefined();
  });
  it("returns the iSell supplier text so the pick can be remembered", async () => {
    expect((await isellImportService.preview(agent, "HAY-1000001", NOW)).isellSupplier).toEqual(expect.any(String));
  });
});

describe("preview: the hotel's location", () => {
  it("returns country, destination and resort of the matched hotel", async () => {
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(h.repo.accommodationLocation).toHaveBeenCalledWith("acc-1");
    expect(out.form).toMatchObject({ country: "c-1", destination: "d-1", resort: "r-1", accommodationId: "acc-1" });
    expect(h.repo.resortLocationByName).not.toHaveBeenCalled();
  });
  it("an incomplete chain fills what exists, without a warning", async () => {
    h.repo.accommodationLocation.mockResolvedValue({ countryId: null, destinationId: null, resortId: "r-1" });
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(out.form.resort).toBe("r-1");
    expect(out.form.country).toBeUndefined();
    expect(out.unresolved).toEqual([]);
  });
  it("an unmatched hotel falls back to the one resort named exactly like iSell's (and still asks for the hotel)", async () => {
    h.repo.findAccommodationId.mockResolvedValue(null);
    h.repo.resortLocationByName.mockResolvedValue({ countryId: "c-2", destinationId: "d-2", resortId: "r-2" });
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(h.repo.accommodationLocation).not.toHaveBeenCalled();
    expect(h.repo.resortLocationByName).toHaveBeenCalledWith(expect.any(String));
    expect(out.form).toMatchObject({ country: "c-2", destination: "d-2", resort: "r-2" });
    expect(out.form.accommodationId).toBeUndefined();
    expect(out.unresolved.map((u) => u.field)).toContain("accommodationId");
  });
  it("no unique resort match leaves the location empty and writes nothing", async () => {
    h.repo.findAccommodationId.mockResolvedValue(null);
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(out.form.resort).toBeUndefined();
    expect(h.repo.insertReading).not.toHaveBeenCalled();
  });
});

describe("preview: cruise and hot tub break (catalogue lookups, read only)", () => {
  const lodgeRow = (over: object = {}) => ({ lodgeId: "lodge-1", lodgeName: "Test Lodge Lumiere", lodgeCode: "LP10001", parkId: "park-1", parkName: "Testfield Luxury Lodges", parkLocation: null, parkCity: null, parkCounty: null, createdAt: new Date("2025-01-01T00:00:00Z"), ...over });
  const giveHotTub = () => h.fakes.read.mockResolvedValue({ overview: overviewOf("overview-hot-tub.html"), read: READ });
  const typeRows = () => [{ id: "ht-package", name: "Package Holiday" }, { id: "ht-hotel", name: "Hotel Only" }, { id: "ht-flight", name: "Flight Only" }, { id: "ht-cruise", name: "Cruise Package" }, { id: "ht-hottub", name: "Hot Tub Break" }];

  it("a hotel whose name and resort match one lodge is a Hot Tub Break with the lodge and park", async () => {
    h.repo.activeHolidayTypes.mockResolvedValue(typeRows());
    h.repo.findLodgesByName.mockResolvedValue([lodgeRow()]);
    giveHotTub();
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(h.repo.findLodgesByName).toHaveBeenCalledWith(["test lodge lumiere"]);
    expect(out.form).toMatchObject({ packageType: "ht-hottub", lodgeId: "lodge-1", parkId: "park-1" });
    expect(h.repo.hotTubShareForOperator).not.toHaveBeenCalled();
  });

  it("the same lodge name at a park that does not match the resort is ruled out", async () => {
    h.repo.activeHolidayTypes.mockResolvedValue(typeRows());
    h.repo.findLodgesByName.mockResolvedValue([lodgeRow({ lodgeId: "lodge-other", parkName: "Wold View Country Park" })]);
    giveHotTub();
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(out.form.packageType).toBe("ht-hotel");
    expect(out.form.lodgeId).toBeUndefined();
  });

  it("two catalogue rows of one lodge (one with a Ref: prefix) are one lodge", async () => {
    h.repo.activeHolidayTypes.mockResolvedValue(typeRows());
    h.repo.findLodgesByName.mockResolvedValue([lodgeRow({ lodgeId: "dup", lodgeCode: "Ref: LP10001" }), lodgeRow({ lodgeId: "real" })]);
    giveHotTub();
    expect((await isellImportService.preview(agent, "HAY-1000001", NOW)).form.lodgeId).toBe("real");
  });

  it("no lodge, and the resolved operator has 80% hot tub bookings (3 or more) in THIS agency: suggested, not silently chosen", async () => {
    h.repo.activeHolidayTypes.mockResolvedValue(typeRows());
    h.repo.hotTubShareForOperator.mockResolvedValue({ total: 5, hotTub: 4 });
    h.fakes.findOperator.mockResolvedValue({ id: "op-1", name: "Test Lodge Holidays" });
    giveHotTub();
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(h.repo.hotTubShareForOperator).toHaveBeenCalledWith("org-1", "op-1");
    expect(out.unresolved.map((u) => u.problemCode)).toEqual(expect.arrayContaining(["HOLIDAY_TYPE_SUGGESTED", "LODGE_UNKNOWN"]));
    h.repo.hotTubShareForOperator.mockResolvedValue({ total: 2, hotTub: 2 });
    expect((await isellImportService.preview(agent, "HAY-1000001", NOW)).unresolved.map((u) => u.problemCode)).not.toContain("HOLIDAY_TYPE_SUGGESTED");
  });

  it("a cruise is a Cruise Package: the cruise line and ship from the catalogue, every hotel looked up for its stay row", async () => {
    h.repo.activeHolidayTypes.mockResolvedValue(typeRows());
    h.repo.findCruiseLineAndShip.mockResolvedValue({ cruiseLine: "Test Cruise Line", ship: "Test Voyager of the Seas" });
    h.repo.findAccommodationId.mockImplementation(async (names: string[]) => (names[0].includes("Puerto") ? "acc-pre" : "acc-post"));
    h.fakes.read.mockResolvedValue({ overview: overviewOf("overview-cruise.html"), read: { ...READ, departureDate: "2027-05-09" } });
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(h.repo.findCruiseLineAndShip).toHaveBeenCalledWith("Test Voyager of the Seas", "Test Cruises");
    expect(h.repo.findLodgesByName).not.toHaveBeenCalled();
    expect(out.form).toMatchObject({ packageType: "ht-cruise", cruiseLine: "Test Cruise Line", preCruiseStay: 2, postCruiseStay: 2 });
    expect(out.form.extraAccommodations?.map((r) => [r.cruiseStay, r.accommodationId])).toEqual([["pre", "acc-pre"], ["post", "acc-post"]]);
  });

  it("a cruise is never created by the one-click import (it stops at the check with CRUISE_USE_BOOKING_FORM, nothing created)", async () => {
    h.repo.activeHolidayTypes.mockResolvedValue(typeRows());
    h.fakes.read.mockResolvedValue({ overview: overviewOf("overview-cruise.html"), read: READ });
    const out = await isellImportService.start(agent, "HAY-1000001", NOW);
    expect(out.detail.status).toBe("needs_review");
    expect(out.detail.problems.map((p) => p.code)).toContain("CRUISE_USE_BOOKING_FORM");
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });
});

describe("preview: a hotel that is not in the catalogue is proposed (added only when the booking is saved)", () => {
  it("the AI chooses from the existing lists; the preview carries pending ids, writes nothing, and asks only for the resort, hotel and address", async () => {
    h.repo.findAccommodationId.mockResolvedValue(null);
    h.fakes.chooseCountry.mockResolvedValue("c-1");
    h.fakes.chooseDestination.mockResolvedValue("d-1");
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(h.fakes.chooseCountry).toHaveBeenCalledWith(expect.objectContaining({ hotelName: expect.any(String), resort: expect.any(String) }), [{ id: "c-1", name: "Testland" }, { id: "c-2", name: "Otherland" }], { orgId: "org-1", userId: "u1" });
    expect(out.form).toMatchObject({ accommodationId: "new:h1", resort: "new:r1", destination: "d-1", country: "c-1" });
    expect(out.pendingCatalogue.map((e) => e.kind)).toEqual(["resort", "hotel"]);
    expect(h.repo.insertReading).not.toHaveBeenCalled();
    expect(h.fakes.createBooking).not.toHaveBeenCalled();
  });

  it("an AI answer that is not one of the offered ids is refused: the hotel stays for the staff", async () => {
    h.repo.findAccommodationId.mockResolvedValue(null);
    h.fakes.chooseCountry.mockResolvedValue("made-up");
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(out.pendingCatalogue).toEqual([]);
    expect(out.unresolved.map((u) => u.problemCode)).toContain("ACCOMMODATION_UNKNOWN");
    expect(h.fakes.chooseDestination).not.toHaveBeenCalled();
  });

  it("a resort with exactly the iSell resort name needs no AI", async () => {
    h.repo.findAccommodationId.mockResolvedValue(null);
    h.repo.findResortsByName.mockResolvedValue([{ id: "r-9", destinationId: "d-1", countryId: "c-1" }]);
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(h.fakes.chooseCountry).not.toHaveBeenCalled();
    expect(out.form).toMatchObject({ resort: "r-9", destination: "d-1", country: "c-1", accommodationId: "new:h1" });
    expect(out.pendingCatalogue.map((e) => e.kind)).toEqual(["hotel"]);
  });

  it("the room type is matched to the room type list, or proposed", async () => {
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(out.form.roomType === "room-1" || out.form.roomType === "new:t1").toBe(true);
  });

  it("an unresolved cruise stay operator is flagged and its supplier returned for remembering", async () => {
    h.repo.activeHolidayTypes.mockResolvedValue([{ id: "ht-cruise", name: "Cruise Package" }]);
    h.fakes.read.mockResolvedValue({ overview: overviewOf("overview-cruise.html"), read: { ...READ, departureDate: "2027-05-09" } });
    h.fakes.findOperator.mockResolvedValue(null);
    const out = await isellImportService.preview(agent, "HAY-1000001", NOW);
    expect(out.unresolved.filter((u) => u.field === "extraAccommodations" && u.problemCode === "TOUR_OPERATOR_UNKNOWN")).toHaveLength(2);
    expect(out.extraRowSuppliers.map((r) => r.supplierText)).toEqual(["Test Beds Limited", "Test Beds Limited"]);
  });
});

describe("availability", () => {
  it("is visible and ready when the reader is ready", async () => {
    expect(await isellImportService.availability(agent)).toEqual({ visible: true, block: null });
  });
  it("is visible but blocked, with the reason, when the login is missing or paused", async () => {
    const block = { code: "ISELL_LOGIN_NEEDED", message: "Add your iSell login first" };
    h.fakes.requestState.mockResolvedValue({ mode: "reader", block });
    expect(await isellImportService.availability(agent)).toEqual({ visible: true, block });
  });
  it("is hidden when iSell is off for the agency or not on its plan", async () => {
    for (const code of ["ISELL_OFF", "ISELL_PLAN_DISABLED"]) {
      h.fakes.requestState.mockResolvedValue({ mode: "off", block: { code, message: "off" } });
      expect((await isellImportService.availability(agent)).visible).toBe(false);
    }
  });
  it("refuses roles that may not import", async () => {
    await expect(isellImportService.availability(scopeOf({ orgRole: "homeworker", orgRoles: ["homeworker"] }))).rejects.toMatchObject({ statusCode: 403 });
  });
});
