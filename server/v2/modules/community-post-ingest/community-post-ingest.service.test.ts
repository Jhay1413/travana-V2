import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  repo: { findBySourceExternalId: vi.fn(), insert: vi.fn(), applyDelivery: vi.fn(), withdraw: vi.fn() },
  copyCommunityImages: vi.fn(),
  deleteCommunityImages: vi.fn(),
}));
vi.mock("./community-post-ingest.repository", () => ({ communityPostIngestRepository: mocks.repo }));
vi.mock("./community-post-ingest.images", () => ({ copyCommunityImages: mocks.copyCommunityImages, deleteCommunityImages: mocks.deleteCommunityImages }));

import { communityPostIngestService, hasContentChanged, isIgnoredDelivery } from "./community-post-ingest.service";
import { parseCommunityPostBody } from "./community-post-ingest.validator";
import type { CommunityPost } from "@shared/schema";

function row(over: Partial<CommunityPost> = {}): CommunityPost {
  return {
    id: "p1", source: "ai-scraper", external_id: "e1", title: "T", subtitle: null, destination: "Spain", country: null, hotel_name: null,
    tour_operator: null, departure_airport: null, board_basis: null, nights: 7, travel_date: "2027-06-01", price: "499.00", price_basis: "pp",
    currency: "GBP", deal_url: null, hashtags: [], images: [], source_image_urls: [], status: "active", withdrawn_at: null,
    content_updated_at: new Date("2026-12-01"), source_updated_at: new Date("2026-12-10T10:00:00Z"), raw_payload: null,
    created_at: new Date(), updated_at: new Date(), hook: null, caption: null, who_for: null, region: "other", ...over,
  } as CommunityPost;
}
const columnsOf = (r: CommunityPost) => ({ ...r, source_updated_at: null, raw_payload: null }) as Parameters<typeof hasContentChanged>[1];
const input = (over: Record<string, unknown> = {}) => parseCommunityPostBody({ title: "T", destination: "Spain", nights: 7, travelDate: "2027-06-01", price: 499, priceBasis: "pp", ...over });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.copyCommunityImages.mockResolvedValue([]);
  mocks.deleteCommunityImages.mockResolvedValue(undefined);
  mocks.repo.insert.mockImplementation(async (d: Record<string, unknown>) => ({ ...row(), ...d }));
  mocks.repo.applyDelivery.mockImplementation(async (id: string, d: Record<string, unknown>) => ({ ...row(), id, ...d }));
});

describe("upsert", () => {
  it("creates a new post as active, remembering the requested photo list", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValue(null);
    mocks.copyCommunityImages.mockResolvedValue([{ url: "/s/a.jpg", sourceUrl: "https://x.test/a.jpg" }]);
    const r = await communityPostIngestService.upsert("e1", input({ images: ["https://x.test/a.jpg", "https://x.test/b.jpg"] }), {});
    expect(r).toMatchObject({ externalId: "e1", status: "active", outcome: "created" });
    const data = mocks.repo.insert.mock.calls[0][0];
    expect(data).toMatchObject({ source: "ai-scraper", external_id: "e1", status: "active", title: "T", price: "499.00" });
    expect(data.source_image_urls).toEqual(["https://x.test/a.jpg", "https://x.test/b.jpg"]);
    expect(mocks.copyCommunityImages).toHaveBeenCalledWith(data.id, ["https://x.test/a.jpg", "https://x.test/b.jpg"], []);
  });

  it("applies an update through the single conditional statement and flags a content change", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValue(row());
    await communityPostIngestService.upsert("e1", input({ price: 599 }), {});
    const [id, columns, opts] = mocks.repo.applyDelivery.mock.calls[0];
    expect(id).toBe("p1");
    expect(columns).not.toHaveProperty("source_updated_at");
    expect(columns).not.toHaveProperty("status");
    expect(opts).toEqual({ incomingSourceUpdatedAt: null, contentChanged: true });
    mocks.repo.applyDelivery.mockClear();
    const same = await communityPostIngestService.upsert("e1", input(), {});
    expect(same.outcome).toBe("updated");
    expect(mocks.repo.applyDelivery.mock.calls[0][2].contentChanged).toBe(false);
  });

  it("compares the requested photo list, so a photo that cannot be fetched is not a change on every re-send", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValue(row({ source_image_urls: ["https://x.test/a.jpg"], images: [] }));
    mocks.copyCommunityImages.mockResolvedValue([]);
    await communityPostIngestService.upsert("e1", input({ images: ["https://x.test/a.jpg"] }), {});
    expect(mocks.repo.applyDelivery.mock.calls[0][2].contentChanged).toBe(false);
    mocks.repo.applyDelivery.mockClear();
    await communityPostIngestService.upsert("e1", input({ images: ["https://x.test/a.jpg", "https://x.test/b.jpg"] }), {});
    expect(mocks.repo.applyDelivery.mock.calls[0][2].contentChanged).toBe(true);
  });

  it("counts the hook, caption and audience as content, and writes the tile from the country and holiday type on every delivery", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValue(row());
    for (const change of [{ hook: "Price drop" }, { caption: "Lovely" }, { whoFor: "Families" }]) {
      mocks.repo.applyDelivery.mockClear();
      await communityPostIngestService.upsert("e1", input(change), {});
      expect(mocks.repo.applyDelivery.mock.calls[0][2].contentChanged).toBe(true);
    }
    mocks.repo.applyDelivery.mockClear();
    await communityPostIngestService.upsert("e1", input({ country: "Spain", hook: "Hot deal", caption: "c", whoFor: "Couples" }), {});
    expect(mocks.repo.applyDelivery.mock.calls[0][1]).toMatchObject({ region: "med", hook: "Hot deal", caption: "c", who_for: "Couples" });
    mocks.repo.applyDelivery.mockClear();
    await communityPostIngestService.upsert("e1", input({ country: "Spain", holidayType: "Cruise Package" }), {});
    expect(mocks.repo.applyDelivery.mock.calls[0][1]).toMatchObject({ region: "cruise" });
    // a changed tile alone (the holiday type is not stored) is not a content change
    mocks.repo.applyDelivery.mockClear();
    await communityPostIngestService.upsert("e1", input({ holidayType: "Cruise Package" }), {});
    expect(mocks.repo.applyDelivery.mock.calls[0][2].contentChanged).toBe(false);
  });

  it("without options the scraper source is used and no form is written (behaviour unchanged)", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValue(null);
    await communityPostIngestService.upsert("e1", input(), {});
    expect(mocks.repo.findBySourceExternalId).toHaveBeenCalledWith("ai-scraper", "e1");
    expect(mocks.repo.insert.mock.calls[0][0]).toMatchObject({ source: "ai-scraper" });
    expect(mocks.repo.insert.mock.calls[0][0]).not.toHaveProperty("form_values");
    mocks.repo.findBySourceExternalId.mockResolvedValue(row());
    await communityPostIngestService.upsert("e1", input(), {});
    expect(mocks.repo.applyDelivery.mock.calls[0][1]).not.toHaveProperty("form_values");
  });

  it("takes a source and a form: looked up and stored under that source", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValue(null);
    await communityPostIngestService.upsert("e1", input(), {}, { source: "json-import", formValues: { price: 1828 } });
    expect(mocks.repo.findBySourceExternalId).toHaveBeenCalledWith("json-import", "e1");
    expect(mocks.repo.insert.mock.calls[0][0]).toMatchObject({ source: "json-import", form_values: { price: 1828 } });
    mocks.repo.findBySourceExternalId.mockResolvedValue(row({ source: "json-import" }));
    await communityPostIngestService.upsert("e1", input(), {}, { source: "json-import", formValues: { price: 1828 } });
    expect(mocks.repo.applyDelivery.mock.calls[0][1]).toMatchObject({ form_values: { price: 1828 } });
  });

  it("counts a changed form as content for a json-import post only (key order does not matter)", async () => {
    const same = { a: 1, b: { c: 2, d: [1, 2] } };
    const existing = row({ source: "json-import", form_values: { b: { d: [1, 2], c: 2 }, a: 1 } } as Partial<CommunityPost>);
    mocks.repo.findBySourceExternalId.mockResolvedValue(existing);
    await communityPostIngestService.upsert("e1", input(), {}, { source: "json-import", formValues: same });
    expect(mocks.repo.applyDelivery.mock.calls[0][2].contentChanged).toBe(false);
    mocks.repo.applyDelivery.mockClear();
    await communityPostIngestService.upsert("e1", input(), {}, { source: "json-import", formValues: { ...same, a: 2 } });
    expect(mocks.repo.applyDelivery.mock.calls[0][2].contentChanged).toBe(true);
    // the same change on a scraper or Deal finder post is not a content change
    expect(hasContentChanged(row({ form_values: { a: 1 } } as Partial<CommunityPost>), { ...columnsOf(row()), form_values: { a: 2 } })).toBe(false);
    expect(hasContentChanged(row({ source: "deal-finder", form_values: { a: 1 } } as Partial<CommunityPost>), { ...columnsOf(row()), form_values: { a: 2 } })).toBe(false);
  });

  it("stamps the tile on a first delivery too", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValue(null);
    mocks.copyCommunityImages.mockResolvedValue([]);
    mocks.repo.insert.mockImplementation(async (d: Record<string, unknown>) => ({ ...row(), ...d }));
    await communityPostIngestService.upsert("e9", input({ country: "Jamaica" }), {});
    expect(mocks.repo.insert.mock.calls[0][0]).toMatchObject({ region: "car", hook: null, caption: null, who_for: null });
  });

  it("passes an incoming sourceUpdatedAt through (the SQL keeps the old value when it is absent)", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValue(row());
    await communityPostIngestService.upsert("e1", input({ sourceUpdatedAt: "2026-12-11T10:00:00Z" }), {});
    expect(mocks.repo.applyDelivery.mock.calls[0][2].incomingSourceUpdatedAt).toEqual(new Date("2026-12-11T10:00:00Z"));
  });

  it("ignores a stale delivery without copying photos or writing", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValue(row());
    const r = await communityPostIngestService.upsert("e1", input({ price: 1, sourceUpdatedAt: "2026-12-09T10:00:00Z" }), {});
    expect(r.outcome).toBe("ignored");
    expect(mocks.repo.applyDelivery).not.toHaveBeenCalled();
    expect(mocks.copyCommunityImages).not.toHaveBeenCalled();
  });

  it("reports ignored (current state) when the conditional update touched nothing", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValueOnce(row()).mockResolvedValue(row({ status: "hidden" }));
    mocks.repo.applyDelivery.mockResolvedValue(null);
    const r = await communityPostIngestService.upsert("e1", input({ sourceUpdatedAt: "2026-12-11T10:00:00Z" }), {});
    expect(r).toMatchObject({ outcome: "ignored", status: "hidden" });
  });

  it("applies a lost first-delivery race as an update and removes the photos it copied", async () => {
    const copied = [{ url: "/s/a.jpg", sourceUrl: "https://x.test/a.jpg" }];
    mocks.copyCommunityImages.mockResolvedValue(copied);
    mocks.repo.findBySourceExternalId.mockResolvedValueOnce(null).mockResolvedValue(row());
    mocks.repo.insert.mockRejectedValue(Object.assign(new Error("dup"), { code: "23505" }));
    expect((await communityPostIngestService.upsert("e1", input(), {})).outcome).toBe("updated");
    expect(mocks.deleteCommunityImages).toHaveBeenCalledWith(copied);
  });

  it("rethrows other insert failures, also removing the copied photos", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValue(null);
    mocks.repo.insert.mockRejectedValue(new Error("x"));
    await expect(communityPostIngestService.upsert("e1", input(), {})).rejects.toThrow("x");
    expect(mocks.deleteCommunityImages).toHaveBeenCalled();
  });

  it("drops an oversized raw payload", async () => {
    mocks.repo.findBySourceExternalId.mockResolvedValue(null);
    await communityPostIngestService.upsert("e1", input(), { big: "x".repeat(200_000) });
    expect(mocks.repo.insert.mock.calls[0][0].raw_payload).toBeNull();
  });
});

describe("isIgnoredDelivery", () => {
  const stored = new Date("2026-12-10T10:00:00Z");
  it("ignores only strictly older deliveries; none or equal or newer applies", () => {
    expect(isIgnoredDelivery(row(), new Date("2026-12-09T00:00:00Z"))).toBe(true);
    expect(isIgnoredDelivery(row(), stored)).toBe(false);
    expect(isIgnoredDelivery(row(), new Date("2026-12-11T00:00:00Z"))).toBe(false);
    expect(isIgnoredDelivery(row(), null)).toBe(false);
  });
  it("a withdrawn post stays withdrawn for a delivery not newer than the withdrawal; newer or undated revives", () => {
    const withdrawn = row({ status: "withdrawn", source_updated_at: null, withdrawn_at: new Date("2026-12-12T12:00:00Z") });
    expect(isIgnoredDelivery(withdrawn, new Date("2026-12-12T11:00:00Z"))).toBe(true);
    expect(isIgnoredDelivery(withdrawn, new Date("2026-12-12T12:00:00Z"))).toBe(true);
    expect(isIgnoredDelivery(withdrawn, new Date("2026-12-12T12:00:01Z"))).toBe(false);
    expect(isIgnoredDelivery(withdrawn, null)).toBe(false);
  });
});

describe("hasContentChanged", () => {
  const base = { ...row(), source_updated_at: null, raw_payload: null };
  it("ignores money formatting and non-content fields", () => {
    expect(hasContentChanged(row(), { ...base, price: "499" })).toBe(false);
    expect(hasContentChanged(row(), { ...base, source_updated_at: new Date() })).toBe(false);
    expect(hasContentChanged(row(), { ...base, images: [{ url: "/u", sourceUrl: "https://x/a.jpg" }] })).toBe(false);
  });
  it("sees content and requested-photo changes", () => {
    expect(hasContentChanged(row(), { ...base, title: "U" })).toBe(true);
    expect(hasContentChanged(row(), { ...base, hashtags: ["a"] })).toBe(true);
    expect(hasContentChanged(row(), { ...base, source_image_urls: ["https://x/a.jpg"] })).toBe(true);
    expect(hasContentChanged(row({ price: null }), { ...base, price: "1.00" })).toBe(true);
  });
});

describe("withdraw and batch", () => {
  it("withdraws, and 404s for an unknown id", async () => {
    mocks.repo.withdraw.mockResolvedValue(row({ status: "withdrawn" }));
    await expect(communityPostIngestService.withdraw("e1")).resolves.toBeUndefined();
    mocks.repo.withdraw.mockResolvedValue(null);
    await expect(communityPostIngestService.withdraw("zz")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("returns a result per item and never lets one failure stop the rest", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.repo.findBySourceExternalId.mockResolvedValue(null);
    mocks.repo.insert.mockImplementationOnce(async () => { throw new Error("db"); });
    const results = await communityPostIngestService.upsertBatch([
      { externalId: "a", title: "A" },
      { externalId: "b", title: "B" },
      { title: "no id" },
      { externalId: "d", title: "D", bogus: true },
    ]);
    expect(results.map((r) => r.outcome)).toEqual(["error", "created", "error", "error"]);
    expect(results[1]).toMatchObject({ externalId: "b", status: "active" });
  });
});
