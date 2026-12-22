import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Scope } from "../../utils/scope";

const h = vi.hoisted(() => ({
  repo: { lock: vi.fn(), destinationCountry: vi.fn(), resortDestination: vi.fn(), findResortId: vi.fn(), findHotelId: vi.fn(), findRoomTypeId: vi.fn() },
  resorts: { create: vi.fn() },
  hotels: { create: vi.fn() },
  rooms: { create: vi.fn() },
  hidden: { assertNotHidden: vi.fn() },
  history: vi.fn(),
  activity: vi.fn(),
  after: [] as Array<() => void>,
}));
vi.mock("./isell-catalogue.repository", () => ({ isellCatalogueRepository: h.repo }));
vi.mock("../../settings/resort/resort.repository", () => ({ resortSettingsRepository: h.resorts }));
vi.mock("../../settings/accommodation/accommodation.repository", () => ({ accommodationSettingsRepository: h.hotels }));
vi.mock("../../settings/room-type/room-type.repository", () => ({ roomTypeSettingsRepository: h.rooms }));
vi.mock("../travel-data/travel-hidden.service", () => ({ travelHiddenService: h.hidden }));
vi.mock("../../settings/catalogue-history/catalogue-history.record", () => ({ recordCatalogueCreates: (...a: unknown[]) => h.history(...a) }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: (...a: unknown[]) => h.activity(...a) } }));
vi.mock("../../config/database", () => ({ afterCommit: (fn: () => void) => h.after.push(fn) }));

import { isellCatalogueService as svc } from "./isell-catalogue.service";

const D = "11111111-1111-4111-8111-111111111111";
const C = "22222222-2222-4222-8222-222222222222";
const R = "33333333-3333-4333-8333-333333333333";
const scopeOf = (over: Partial<Scope> = {}): Scope => ({ orgId: "org-1", branchId: "b1", orgRole: "agent", orgRoles: ["agent"], userId: "u1", branchType: "shop", ownsHomeworkerBranch: false, ...over });
const agent = scopeOf();

const PENDING = [
  { token: "r1", kind: "resort", name: "Test Bay", destinationId: D, countryId: C },
  { token: "h1", kind: "hotel", name: "Hotel Test Sol", destinationId: D, countryId: C, resortToken: "r1" },
  { token: "t1", kind: "roomType", name: "Double or Twin Standard" },
];
const payload = (over: object = {}) => ({ pendingCatalogue: PENDING, primaryAccommodation: { accomodation_id: "new:h1", room_type: "new:t1", no_of_nights: 7 }, extraAccommodations: [] as Array<Record<string, unknown>>, ...over });

beforeEach(() => {
  for (const fn of [...Object.values(h.repo), h.resorts.create, h.hotels.create, h.rooms.create, h.hidden.assertNotHidden, h.history, h.activity]) fn.mockReset();
  h.after.length = 0;
  h.repo.lock.mockResolvedValue(undefined);
  h.repo.destinationCountry.mockResolvedValue(C);
  h.repo.resortDestination.mockResolvedValue(D);
  h.repo.findResortId.mockResolvedValue(null);
  h.repo.findHotelId.mockResolvedValue(null);
  h.repo.findRoomTypeId.mockResolvedValue(null);
  h.hidden.assertNotHidden.mockResolvedValue(undefined);
  h.resorts.create.mockResolvedValue({ id: "resort-new" });
  h.hotels.create.mockResolvedValue({ id: "hotel-new" });
  h.rooms.create.mockResolvedValue({ id: "room-new" });
});

describe("resolve: add on save", () => {
  it("adds the resort under the EXISTING destination, then the hotel under it, then the room type, and returns the rows with real ids", async () => {
    const out = await svc.resolve(agent, payload());
    expect(h.resorts.create).toHaveBeenCalledWith({ name: "Test Bay", destination_id: D });
    expect(h.hotels.create).toHaveBeenCalledWith({ name: "Hotel Test Sol", resorts_id: "resort-new" }, {});
    expect(h.rooms.create).toHaveBeenCalledWith({ name: "Double or Twin Standard" });
    expect(out.primaryAccommodation).toEqual({ accomodation_id: "hotel-new", room_type: "room-new", no_of_nights: 7 });
  });

  it("never creates a country or a destination (only resorts, hotels and room types are written)", async () => {
    await svc.resolve(agent, payload());
    expect(h.resorts.create).toHaveBeenCalledTimes(1);
    expect(h.hotels.create).toHaveBeenCalledTimes(1);
  });

  it("works on EXTRA accommodation rows too (hotel and room type)", async () => {
    const out = await svc.resolve(agent, payload({ primaryAccommodation: null, extraAccommodations: [{ accomodation_id: "new:h1", room_type: "new:t1", booking_ref: "5550011" }, { accomodation_id: "real-id", room_type: "real-room" }] }));
    expect(out.extraAccommodations).toEqual([{ accomodation_id: "hotel-new", room_type: "room-new", booking_ref: "5550011" }, { accomodation_id: "real-id", room_type: "real-room" }]);
    expect(h.hotels.create).toHaveBeenCalledTimes(1);
  });

  it("re-checks by name inside the lock: a hotel, resort or room type another save added meanwhile is reused, not added twice", async () => {
    h.repo.findResortId.mockResolvedValue("resort-existing");
    h.repo.findHotelId.mockResolvedValue("hotel-existing");
    h.repo.findRoomTypeId.mockResolvedValue("room-existing");
    const out = await svc.resolve(agent, payload());
    expect(h.repo.lock).toHaveBeenCalled();
    expect(h.resorts.create).not.toHaveBeenCalled();
    expect(h.hotels.create).not.toHaveBeenCalled();
    expect(h.rooms.create).not.toHaveBeenCalled();
    expect(out.primaryAccommodation).toMatchObject({ accomodation_id: "hotel-existing", room_type: "room-existing" });
    expect(h.after).toHaveLength(0);
  });

  it("a hotel under an existing resort needs that resort to exist under the named destination", async () => {
    const entries = [{ token: "h1", kind: "hotel", name: "Hotel Test Sol", destinationId: D, countryId: C, resortId: R }];
    await svc.resolve(agent, payload({ pendingCatalogue: entries, primaryAccommodation: { accomodation_id: "new:h1" } }));
    expect(h.hotels.create).toHaveBeenCalledWith({ name: "Hotel Test Sol", resorts_id: R }, {});
    h.repo.resortDestination.mockResolvedValue("another-destination");
    await expect(svc.resolve(agent, payload({ pendingCatalogue: entries, primaryAccommodation: { accomodation_id: "new:h1" } }))).rejects.toMatchObject({ statusCode: 400 });
  });

  it("refuses a destination that is not in that country, or does not exist", async () => {
    h.repo.destinationCountry.mockResolvedValue("some-other-country");
    await expect(svc.resolve(agent, payload())).rejects.toMatchObject({ statusCode: 400 });
    h.repo.destinationCountry.mockResolvedValue(undefined);
    await expect(svc.resolve(agent, payload())).rejects.toMatchObject({ statusCode: 400 });
    expect(h.resorts.create).not.toHaveBeenCalled();
  });

  it("a name a Super Admin hid cannot be added (the save fails, nothing is kept)", async () => {
    h.hidden.assertNotHidden.mockRejectedValue(Object.assign(new Error("hidden"), { statusCode: 409 }));
    await expect(svc.resolve(agent, payload())).rejects.toMatchObject({ statusCode: 409 });
  });

  it("a pending id with no entry in the list is refused", async () => {
    await expect(svc.resolve(agent, payload({ pendingCatalogue: [] }))).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.resolve(agent, payload({ pendingCatalogue: [{ token: "zzz", kind: "roomType", name: "x" }] }))).rejects.toMatchObject({ statusCode: 400 });
  });

  it("an invalid proposal (name over 200 characters) is refused again by the service", async () => {
    await expect(svc.resolve(agent, payload({ pendingCatalogue: [{ ...PENDING[1], name: "x".repeat(201) }, PENDING[0]] }))).rejects.toMatchObject({ statusCode: 400 });
  });

  it("only what the booking rows still point at is added: a real pick drops the proposal", async () => {
    const out = await svc.resolve(agent, payload({ primaryAccommodation: { accomodation_id: "real-hotel", room_type: "real-room" } }));
    expect(out.primaryAccommodation).toEqual({ accomodation_id: "real-hotel", room_type: "real-room" });
    expect(h.resorts.create).not.toHaveBeenCalled();
    expect(h.hotels.create).not.toHaveBeenCalled();
    expect(h.repo.lock).not.toHaveBeenCalled();
  });

  it("the history, created-by stamps and activity log run only AFTER the booking commits (so a rollback leaves no trace)", async () => {
    await svc.resolve(agent, payload());
    expect(h.history).not.toHaveBeenCalled();
    expect(h.activity).not.toHaveBeenCalled();
    h.after.forEach((fn) => fn());
    expect(h.history).toHaveBeenCalledWith("resorts", ["resort-new"], { userId: "u1", orgId: "org-1" });
    expect(h.history).toHaveBeenCalledWith("accommodation-list", ["hotel-new"], { userId: "u1", orgId: "org-1" });
    expect(h.history).toHaveBeenCalledWith("room-types", ["room-new"], { userId: "u1", orgId: "org-1" });
    expect(h.activity).toHaveBeenCalledWith(agent, "catalogue.added_from_isell", expect.any(Object), expect.any(Object));
  });
});

describe("roles", () => {
  it("org_admin, branch_manager and agent may add; homeworker, referral agent and social media manager may not", async () => {
    for (const role of ["org_admin", "branch_manager", "agent"] as const) await expect(svc.resolve(scopeOf({ orgRole: role, orgRoles: [role] }), payload())).resolves.toBeTruthy();
    for (const roles of [["homeworker"], ["agent", "homeworker"], ["referral_agent"], ["social_media_manager"]] as const) {
      await expect(svc.resolve(scopeOf({ orgRole: roles[0], orgRoles: [...roles] }), payload())).rejects.toMatchObject({ statusCode: 403 });
    }
  });
  it("a booking with no pending id never needs the role (nothing is added, nothing is checked)", async () => {
    const out = await svc.resolve(scopeOf({ orgRole: "homeworker", orgRoles: ["homeworker"] }), payload({ primaryAccommodation: { accomodation_id: "real" } }));
    expect(out.primaryAccommodation).toEqual({ accomodation_id: "real" });
    expect(svc.needsResolving(payload({ primaryAccommodation: { accomodation_id: "real" } }))).toBe(false);
    expect(svc.needsResolving(payload())).toBe(true);
  });
});
