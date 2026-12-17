import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  repo: { findFeedPaginated: vi.fn(), findOwnLive: vi.fn(), insert: vi.fn(), updateOwn: vi.fn(), withdrawOwn: vi.fn() },
  resolveImages: vi.fn(),
  record: vi.fn(),
  listAirports: vi.fn(),
  listCatalogue: vi.fn(),
  listActiveOptions: vi.fn(),
  importFromPage: vi.fn(),
  mapJsonToIds: vi.fn(),
  presignPut: vi.fn(),
}));

vi.mock("./deal-finder.repository", () => ({ dealFinderRepository: mocks.repo }));
vi.mock("./deal-finder.images", () => ({ resolveDealFinderImages: mocks.resolveImages, newDealFinderPostId: () => "post-1" }));
vi.mock("../activity-log/activity-log.service", () => ({ activityLogService: { recordEntity: mocks.record } }));
vi.mock("../airport/airport.service", () => ({ airportService: { listAirports: mocks.listAirports } }));
vi.mock("../tour-operator/tour-operator.service", () => ({ tourOperatorService: { listActiveCatalogue: mocks.listCatalogue } }));
vi.mock("../scraper/scraper.service", () => ({ scraperService: { listActiveOptions: mocks.listActiveOptions, importFromPage: mocks.importFromPage } }));
vi.mock("../json-mapper/json-mapper.service", () => ({ jsonMapperService: { mapJsonToIds: mocks.mapJsonToIds } }));
vi.mock("../../utils/image-storage", async () => {
  const actual = await vi.importActual<typeof import("../../utils/image-storage")>("../../utils/image-storage");
  return { ...actual, getPresignedPutUrl: mocks.presignPut };
});

import { dealFinderService } from "./deal-finder.service";
import type { DealFinderPostInput } from "./deal-finder.types";

const ME = "df-1";
const T0 = new Date("2026-12-01T10:00:00Z");

function input(over: Partial<DealFinderPostInput["deal"]> = {}, rest: Partial<DealFinderPostInput> = {}): DealFinderPostInput {
  return {
    deal: {
      title: "Costa Escape", subtitle: null, destination: "Costa del Sol", country: "Spain", hotelName: "Hotel Sol", tourOperator: "TUI",
      departureAirport: "Manchester (MAN)", boardBasis: "All Inclusive", nights: 7, travelDate: "2027-06-01", price: "499.00", priceBasis: "pp",
      currency: "GBP", dealUrl: null, hashtags: ["sun"], hook: null, caption: null, whoFor: null, holidayType: null, ...over,
    },
    images: ["https://cdn.test/a.jpg"],
    formValues: { quoteTitle: "Costa Escape" },
    ...rest,
  };
}

/** A stored row that matches input() exactly, so only a real edit looks like a change. */
function stored(over: Record<string, unknown> = {}) {
  return {
    id: "post-1", source: "deal-finder", external_id: "post-1", status: "active", created_by: ME,
    title: "Costa Escape", subtitle: null, destination: "Costa del Sol", country: "Spain", hotel_name: "Hotel Sol", tour_operator: "TUI",
    departure_airport: "Manchester (MAN)", board_basis: "All Inclusive", nights: 7, travel_date: "2027-06-01", price: "499.00", price_basis: "pp",
    currency: "GBP", deal_url: null, hashtags: ["sun"],
    images: [{ url: "/stored.jpg", sourceUrl: "https://cdn.test/a.jpg" }], source_image_urls: ["https://cdn.test/a.jpg"],
    form_values: { quoteTitle: "Costa Escape" }, created_at: T0, updated_at: T0, content_updated_at: T0, withdrawn_at: null,
    hook: null, caption: null, who_for: null, region: "med", ...over,
  };
}

const FACETS = { when: { today: 0, yesterday: 0, week: 0, all: 0 }, regions: [], dests: [], price: [], board: [], who: [], from: [] };
const FEED_FILTERS = { page: 1, pageSize: 24, when: "all" as const, sort: "new" as const, regions: [], dests: [], price: [], board: [], who: [], from: [], owner: "all" as const };
const derived = { price_per_person: "499.00", is_new: false, poster_name: null };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveImages.mockResolvedValue([{ url: "/stored.jpg", sourceUrl: "https://cdn.test/a.jpg" }]);
});

describe("list", () => {
  it("maps rows, marks own posts and only reports hidden on the caller's own", async () => {
    const row = (over: Record<string, unknown>) => ({ ...stored(), ...derived, ...over });
    mocks.repo.findFeedPaginated.mockResolvedValue({
      rows: [row({ id: "a", created_by: ME, status: "hidden" }), row({ id: "b", created_by: "other", status: "hidden" }), row({ id: "c", created_by: null, status: "active" })],
      total: 3, facets: FACETS, summary: { all: 3, newToday: 0 },
    });
    const filters = FEED_FILTERS;
    const page = await dealFinderService.list(ME, filters);
    expect(mocks.repo.findFeedPaginated).toHaveBeenCalledWith(filters, ME);
    expect(page).toMatchObject({ total: 3, page: 1, pageSize: 24, facets: FACETS, summary: { all: 3, newToday: 0 } });
    expect(page.items[0]).toMatchObject({ region: "med", regionLabel: "Mediterranean", hook: null, caption: null, whoFor: null, posterName: null, pricePerPerson: "499.00", isNew: false });
    expect(page.items.map((i) => [i.id, i.mine, i.status])).toEqual([["a", true, "hidden"], ["b", false, "active"], ["c", false, "active"]]);
    expect(page.items[0].images).toEqual([{ url: "/stored.jpg" }]);
    expect(page.items[0].createdAt).toBe(T0.toISOString());
  });
});

describe("getOwn", () => {
  it("returns the post with its form values and hashtags", async () => {
    mocks.repo.findOwnLive.mockResolvedValue(stored({ status: "hidden" }));
    const post = await dealFinderService.getOwn(ME, "post-1");
    expect(mocks.repo.findOwnLive).toHaveBeenCalledWith("post-1", ME);
    expect(post).toMatchObject({ id: "post-1", mine: true, status: "hidden", hashtags: ["sun"], formValues: { quoteTitle: "Costa Escape" } });
  });
  it("404 'Deal not found' when it is not theirs, withdrawn or missing", async () => {
    mocks.repo.findOwnLive.mockResolvedValue(null);
    await expect(dealFinderService.getOwn(ME, "x")).rejects.toMatchObject({ statusCode: 404, message: "Deal not found" });
  });
});

describe("create", () => {
  it("copies the photos under the new id, inserts a deal-finder row tied to the caller, and logs it with no agency", async () => {
    mocks.repo.insert.mockResolvedValue(stored());
    const post = await dealFinderService.create(ME, input());
    expect(mocks.resolveImages).toHaveBeenCalledWith("post-1", ["https://cdn.test/a.jpg"], []);
    expect(mocks.repo.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "post-1", source: "deal-finder", external_id: "post-1", status: "active", created_by: ME,
        title: "Costa Escape", hotel_name: "Hotel Sol", price: "499.00", price_basis: "pp",
        images: [{ url: "/stored.jpg", sourceUrl: "https://cdn.test/a.jpg" }], source_image_urls: ["https://cdn.test/a.jpg"],
        form_values: { quoteTitle: "Costa Escape" },
      }),
    );
    expect(post.id).toBe("post-1");
    expect(mocks.record).toHaveBeenCalledWith({ orgId: null, userId: ME }, "community_post.created", { type: "community_post", id: "post-1", label: "Costa Escape" });
  });
  it("writes the card fields and the tile (from the country and the form's holiday type) on create", async () => {
    mocks.repo.insert.mockResolvedValue(stored());
    await dealFinderService.create(ME, input({ hook: "Price drop", caption: "Lovely", whoFor: "Couples" }));
    expect(mocks.repo.insert.mock.calls[0][0]).toMatchObject({ hook: "Price drop", caption: "Lovely", who_for: "Couples", region: "med" });
    mocks.repo.insert.mockClear();
    await dealFinderService.create(ME, input({ country: "Spain", holidayType: "Cruise Package" }));
    expect(mocks.repo.insert.mock.calls[0][0]).toMatchObject({ region: "cruise" });
    mocks.repo.insert.mockClear();
    await dealFinderService.create(ME, input({ country: "Thailand" }));
    expect(mocks.repo.insert.mock.calls[0][0]).toMatchObject({ region: "other" });
  });
  it("does not insert when the photos are refused", async () => {
    mocks.resolveImages.mockRejectedValue(Object.assign(new Error("bad"), { statusCode: 400 }));
    await expect(dealFinderService.create(ME, input())).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.repo.insert).not.toHaveBeenCalled();
    expect(mocks.record).not.toHaveBeenCalled();
  });
});

describe("update", () => {
  it("404 when the post is not theirs / withdrawn, and writes nothing", async () => {
    mocks.repo.findOwnLive.mockResolvedValue(null);
    await expect(dealFinderService.update(ME, "post-1", input())).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.repo.updateOwn).not.toHaveBeenCalled();
  });

  it("a real content change (price) sets contentChanged = true", async () => {
    mocks.repo.findOwnLive.mockResolvedValue(stored());
    mocks.repo.updateOwn.mockResolvedValue(stored({ price: "599.00" }));
    const result = await dealFinderService.update(ME, "post-1", input({ price: "599.00" }));
    expect(result.contentChanged).toBe(true);
    expect(mocks.repo.updateOwn).toHaveBeenCalledWith("post-1", ME, expect.objectContaining({ price: "599.00" }), true);
    expect(mocks.record).toHaveBeenCalledWith({ orgId: null, userId: ME }, "community_post.edited", expect.anything(), { metadata: { contentChanged: true } });
  });

  it("a changed hook, caption or audience is a content change; a changed holiday type alone only moves the tile", async () => {
    mocks.repo.findOwnLive.mockResolvedValue(stored());
    mocks.repo.updateOwn.mockResolvedValue(stored());
    for (const change of [{ hook: "Hot deal" }, { caption: "New words" }, { whoFor: "Groups" as const }]) {
      mocks.repo.updateOwn.mockClear();
      expect((await dealFinderService.update(ME, "post-1", input(change))).contentChanged).toBe(true);
    }
    mocks.repo.updateOwn.mockClear();
    expect((await dealFinderService.update(ME, "post-1", input({ holidayType: "Cruise Package" }))).contentChanged).toBe(false);
    expect(mocks.repo.updateOwn.mock.calls[0][2]).toMatchObject({ region: "cruise" });
  });

  it("a change to the photo list is a content change", async () => {
    mocks.repo.findOwnLive.mockResolvedValue(stored());
    mocks.repo.updateOwn.mockResolvedValue(stored());
    const result = await dealFinderService.update(ME, "post-1", input({}, { images: ["https://cdn.test/a.jpg", "https://cdn.test/b.jpg"] }));
    expect(result.contentChanged).toBe(true);
  });

  it("saving the same deal again (even with different form values) is not a content change", async () => {
    mocks.repo.findOwnLive.mockResolvedValue(stored());
    mocks.repo.updateOwn.mockResolvedValue(stored());
    const result = await dealFinderService.update(ME, "post-1", input({}, { formValues: { quoteTitle: "Costa Escape", note: "only the form changed" } }));
    expect(result.contentChanged).toBe(false);
    expect(mocks.repo.updateOwn).toHaveBeenCalledWith("post-1", ME, expect.objectContaining({ form_values: { quoteTitle: "Costa Escape", note: "only the form changed" } }), false);
  });

  it("an equal price written differently (499 vs 499.00) is not a change", async () => {
    mocks.repo.findOwnLive.mockResolvedValue(stored({ price: "499.00" }));
    mocks.repo.updateOwn.mockResolvedValue(stored());
    expect((await dealFinderService.update(ME, "post-1", input({ price: "499.00" }))).contentChanged).toBe(false);
  });

  it("reuses the stored photos of the post and keeps the status out of the write", async () => {
    const existing = stored({ status: "hidden" });
    mocks.repo.findOwnLive.mockResolvedValue(existing);
    mocks.repo.updateOwn.mockResolvedValue(existing);
    await dealFinderService.update(ME, "post-1", input());
    expect(mocks.resolveImages).toHaveBeenCalledWith("post-1", ["https://cdn.test/a.jpg"], existing.images);
    expect(Object.keys(mocks.repo.updateOwn.mock.calls[0][2])).not.toContain("status");
  });

  it("404 when the post was withdrawn between the read and the write", async () => {
    mocks.repo.findOwnLive.mockResolvedValue(stored());
    mocks.repo.updateOwn.mockResolvedValue(null);
    await expect(dealFinderService.update(ME, "post-1", input({ price: "1.00" }))).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("update with the stored copy addresses (what the form sends back)", () => {
  const copies = [
    { url: "/stored-a.jpg", sourceUrl: "https://cdn.test/a.jpg" },
    { url: "/stored-q.jpg", sourceUrl: "/api/v2/files/img?key=quote-images%2F1-q.jpg" },
  ];

  it("a no-op edit that sends the stored copy URLs is not a content change, and nothing is copied twice", async () => {
    const existing = stored({ images: copies, source_image_urls: copies.map((c) => c.sourceUrl) });
    mocks.repo.findOwnLive.mockResolvedValue(existing);
    mocks.repo.updateOwn.mockResolvedValue(existing);
    mocks.resolveImages.mockResolvedValue(copies);
    const result = await dealFinderService.update(ME, "post-1", input({}, { images: ["/stored-a.jpg", "/stored-q.jpg"] }));
    expect(result.contentChanged).toBe(false);
    // The photo resolver sees the ORIGINAL addresses, so it reuses the stored copies.
    expect(mocks.resolveImages).toHaveBeenCalledWith("post-1", copies.map((c) => c.sourceUrl), copies);
    expect(mocks.repo.updateOwn).toHaveBeenCalledWith("post-1", ME, expect.objectContaining({ source_image_urls: copies.map((c) => c.sourceUrl) }), false);
  });

  it("a photo that could not be copied on create does not make a re-save look like a change", async () => {
    // The deal asked for two photos; only the first was stored. The form can only send back the first.
    const existing = stored({
      images: [copies[0]],
      source_image_urls: ["https://cdn.test/a.jpg", "https://cdn.test/broken.jpg"],
    });
    mocks.repo.findOwnLive.mockResolvedValue(existing);
    mocks.repo.updateOwn.mockResolvedValue(existing);
    mocks.resolveImages.mockResolvedValue([copies[0]]);
    const result = await dealFinderService.update(ME, "post-1", input({}, { images: ["/stored-a.jpg"] }));
    expect(result.contentChanged).toBe(false);
  });

  it("adding or removing a photo is still a change", async () => {
    const existing = stored({ images: copies, source_image_urls: copies.map((c) => c.sourceUrl) });
    mocks.repo.findOwnLive.mockResolvedValue(existing);
    mocks.repo.updateOwn.mockResolvedValue(existing);
    mocks.resolveImages.mockResolvedValue([copies[0]]);
    expect((await dealFinderService.update(ME, "post-1", input({}, { images: ["/stored-a.jpg"] }))).contentChanged).toBe(true);
    mocks.resolveImages.mockResolvedValue(copies);
    expect((await dealFinderService.update(ME, "post-1", input({}, { images: ["/stored-a.jpg", "/stored-q.jpg", "https://cdn.test/new.jpg"] }))).contentChanged).toBe(true);
  });

  it("reordering the photos is a change", async () => {
    const existing = stored({ images: copies, source_image_urls: copies.map((c) => c.sourceUrl) });
    mocks.repo.findOwnLive.mockResolvedValue(existing);
    mocks.repo.updateOwn.mockResolvedValue(existing);
    mocks.resolveImages.mockResolvedValue([copies[1], copies[0]]);
    expect((await dealFinderService.update(ME, "post-1", input({}, { images: ["/stored-q.jpg", "/stored-a.jpg"] }))).contentChanged).toBe(true);
  });
});

describe("remove", () => {
  it("withdraws an own post and reports when", async () => {
    const at = new Date("2026-12-02T09:00:00Z");
    mocks.repo.withdrawOwn.mockResolvedValue({ post: stored({ status: "withdrawn", withdrawn_at: at }), changed: true });
    await expect(dealFinderService.remove(ME, "post-1")).resolves.toEqual({ id: "post-1", status: "withdrawn", withdrawnAt: at.toISOString() });
    expect(mocks.repo.withdrawOwn).toHaveBeenCalledWith("post-1", ME);
    expect(mocks.record).toHaveBeenCalledWith({ orgId: null, userId: ME }, "community_post.removed", expect.objectContaining({ id: "post-1" }));
  });
  it("a hidden post stays hidden", async () => {
    const at = new Date("2026-12-02T09:00:00Z");
    mocks.repo.withdrawOwn.mockResolvedValue({ post: stored({ status: "hidden", withdrawn_at: at }), changed: true });
    expect((await dealFinderService.remove(ME, "post-1")).status).toBe("hidden");
  });
  it("removing a post that is already gone answers the same but is not logged again", async () => {
    const at = new Date("2026-12-02T09:00:00Z");
    mocks.repo.withdrawOwn.mockResolvedValue({ post: stored({ status: "withdrawn", withdrawn_at: at }), changed: false });
    await expect(dealFinderService.remove(ME, "post-1")).resolves.toMatchObject({ id: "post-1", status: "withdrawn", withdrawnAt: at.toISOString() });
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("404 when it is not theirs or unknown", async () => {
    mocks.repo.withdrawOwn.mockResolvedValue(null);
    await expect(dealFinderService.remove(ME, "x")).rejects.toMatchObject({ statusCode: 404, message: "Deal not found" });
    expect(mocks.record).not.toHaveBeenCalled();
  });
});

describe("presignUploads", () => {
  it("keys every file under community-posts/uploads/<userId>/ and returns the proxy URL", async () => {
    mocks.presignPut.mockImplementation(async (key: string) => `https://s3.test/${key}?sig=1`);
    const [one, two] = await dealFinderService.presignUploads(ME, [{ contentType: "image/jpeg", size: 1234 }, { contentType: "image/png", size: 99 }]);
    expect(one.key).toMatch(new RegExp(`^community-posts/uploads/${ME}/\\d+-[0-9a-f-]+\\.jpg$`));
    expect(two.key).toMatch(/\.png$/);
    expect(one.uploadUrl).toContain(one.key);
    expect(one.proxyUrl).toBe(`/api/v2/files/img?key=${encodeURIComponent(one.key)}`);
    expect(mocks.presignPut).toHaveBeenCalledWith(one.key, "image/jpeg", 1234);
    expect(mocks.presignPut).toHaveBeenCalledWith(two.key, "image/png", 99);
  });
  it("takes the extension from the content type, never from the file name", async () => {
    mocks.presignPut.mockResolvedValue("https://s3.test/x");
    const [one] = await dealFinderService.presignUploads(ME, [{ filename: "evil.php", contentType: "image/webp", size: 10 } as never]);
    expect(one.key).toMatch(/\.webp$/);
    expect(one.key).not.toContain("php");
  });
});

describe("pickers", () => {
  it("tour operators: the global catalogue with no agency link, commission or weeks", async () => {
    mocks.listCatalogue.mockResolvedValue([{ id: "op1", name: "TUI", code: "TUI", logo_url: null }]);
    expect(await dealFinderService.listTourOperators()).toEqual([
      { id: "op1", linkId: null, name: "TUI", logo_url: null, code: "TUI", commission_percentage: null, balance_due_weeks: null, is_active: true },
    ]);
  });
  it("supplier scrapers: key and name only, flagged active", async () => {
    mocks.listActiveOptions.mockResolvedValue([{ supplierKey: "tui", supplierName: "TUI" }]);
    expect(await dealFinderService.listSuppliers()).toEqual([{ supplierKey: "tui", supplierName: "TUI", isActive: true }]);
  });
  it("airports come straight from the airport service", async () => {
    mocks.listAirports.mockResolvedValue([{ id: "a1" }]);
    expect(await dealFinderService.listAirports()).toEqual([{ id: "a1" }]);
  });
});

describe("importPage", () => {
  const result = {
    quote: { hotel: "x" }, validation: { level: "ok", issues: [] }, supplierKey: "tui", supplierName: "TUI", created: false, specGenerated: false,
    specRestored: false, specNeedsReview: false, aiFilled: [], notes: [],
  };
  it("runs the import with no org and no user-scoped metering, and shapes the same response as an agent's import", async () => {
    mocks.importFromPage.mockResolvedValue(result);
    const body = { url: "https://www.tui.co.uk/x", text: "page" };
    const out = await dealFinderService.importPage(ME, body);
    const [calledBody, scope, userId] = mocks.importFromPage.mock.calls[0];
    expect(calledBody).toBe(body);
    expect(scope).toEqual({ orgId: null, userId: ME });
    expect(userId).toBe(ME);
    expect(out).toEqual({ data: { hotel: "x", validation: result.validation }, message: "Imported deal from TUI" });
  });
});

describe("mapToIds", () => {
  it("maps with no org and no write permission (so it never creates a tour operator)", async () => {
    mocks.mapJsonToIds.mockResolvedValue({ tourOperatorId: "op1" });
    const body = { tourOperator: "TUI" };
    await expect(dealFinderService.mapToIds(ME, body)).resolves.toEqual({ tourOperatorId: "op1" });
    expect(mocks.mapJsonToIds).toHaveBeenCalledWith(body, null, ME, false);
  });
});
