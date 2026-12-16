import { describe, it, expect, beforeEach, vi } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "../../config/database";

// Never download or upload anything: photos are not what this file is about.
vi.mock("./community-post-ingest.images", () => ({
  copyCommunityImages: vi.fn(async (_id: string, urls: string[]) => urls.map((u) => ({ url: `/stored/${u.split("/").pop()}`, sourceUrl: u }))),
  deleteCommunityImages: vi.fn(async () => undefined),
}));

import { communityPostIngestService } from "./community-post-ingest.service";
import { communityPostIngestRepository } from "./community-post-ingest.repository";
import { parseCommunityPostBody } from "./community-post-ingest.validator";
import { COMMUNITY_POST_SOURCE } from "./community-post-ingest.types";

const body = (over: Record<string, unknown> = {}) => parseCommunityPostBody({ title: "Costa", destination: "Spain", nights: 7, price: 499, priceBasis: "pp", ...over });
const find = () => communityPostIngestRepository.findBySourceExternalId(COMMUNITY_POST_SOURCE, "e1");

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "community_posts" CASCADE`);
});

describe("ingest upsert (DB)", () => {
  it("creates then updates the same row, moving content_updated_at only on a real change", async () => {
    const created = await communityPostIngestService.upsert("e1", body({ images: ["https://x.test/a.jpg"] }), {});
    expect(created.outcome).toBe("created");
    const first = (await find())!;
    expect(first.images).toEqual([{ url: "/stored/a.jpg", sourceUrl: "https://x.test/a.jpg" }]);
    expect(first.source_image_urls).toEqual(["https://x.test/a.jpg"]);
    expect(first.price).toBe("499.00");

    await new Promise((r) => setTimeout(r, 15));
    const same = await communityPostIngestService.upsert("e1", body({ images: ["https://x.test/a.jpg"] }), {});
    expect(same).toMatchObject({ id: created.id, outcome: "updated" });
    expect((await find())!.content_updated_at.getTime()).toBe(first.content_updated_at.getTime());

    await communityPostIngestService.upsert("e1", body({ price: 599, images: ["https://x.test/a.jpg"] }), {});
    const changed = (await find())!;
    expect(changed.price).toBe("599.00");
    expect(changed.content_updated_at.getTime()).toBeGreaterThan(first.content_updated_at.getTime());
  });

  it("ignores a stale sourceUpdatedAt", async () => {
    await communityPostIngestService.upsert("e1", body({ sourceUpdatedAt: "2026-12-10T10:00:00Z" }), {});
    const r = await communityPostIngestService.upsert("e1", body({ title: "Old", sourceUpdatedAt: "2026-12-01T10:00:00Z" }), {});
    expect(r.outcome).toBe("ignored");
    expect((await find())!.title).toBe("Costa");
  });

  it("keeps the old sourceUpdatedAt when a delivery has none, and never moves it backwards", async () => {
    await communityPostIngestService.upsert("e1", body({ sourceUpdatedAt: "2026-12-10T10:00:00Z" }), {});
    await communityPostIngestService.upsert("e1", body({ title: "No stamp" }), {});
    expect((await find())!.source_updated_at!.toISOString()).toBe("2026-12-10T10:00:00.000Z");
    expect((await find())!.title).toBe("No stamp");
  });

  it("withdraws (recording when), brings back on a newer or undated delivery, ignores an older one", async () => {
    await communityPostIngestService.upsert("e1", body(), {});
    await communityPostIngestService.withdraw("e1");
    const withdrawn = (await find())!;
    expect(withdrawn.status).toBe("withdrawn");
    expect(withdrawn.withdrawn_at).not.toBeNull();

    // an old retry (stamped before the withdrawal) stays withdrawn
    const old = await communityPostIngestService.upsert("e1", body({ title: "Old", sourceUpdatedAt: "2020-01-01T00:00:00Z" }), {});
    expect(old.outcome).toBe("ignored");
    expect((await find())!.status).toBe("withdrawn");

    // a newer stamp revives it and clears the mark
    const newer = await communityPostIngestService.upsert("e1", body({ title: "New", sourceUpdatedAt: "2099-01-01T00:00:00Z" }), {});
    expect(newer).toMatchObject({ outcome: "updated", status: "active" });
    expect((await find())!.withdrawn_at).toBeNull();

    // withdraw again, then an undated delivery revives too
    await communityPostIngestService.withdraw("e1");
    expect((await communityPostIngestService.upsert("e1", body(), {})).status).toBe("active");
    await expect(communityPostIngestService.withdraw("missing")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("never unhides: a hidden post stays hidden through updates and a withdrawal", async () => {
    await communityPostIngestService.upsert("e1", body(), {});
    await db.execute(sql`UPDATE community_posts SET status = 'hidden'`);
    expect((await communityPostIngestService.upsert("e1", body({ price: 1 }), {})).status).toBe("hidden");
    await communityPostIngestService.withdraw("e1");
    const after = (await find())!;
    expect(after.status).toBe("hidden");
    expect(after.withdrawn_at).not.toBeNull();
  });

  it("applies the stale check atomically: two racing deliveries leave the newer one", async () => {
    await communityPostIngestService.upsert("e1", body({ sourceUpdatedAt: "2026-12-01T00:00:00Z" }), {});
    await Promise.all([
      communityPostIngestService.upsert("e1", body({ title: "Newer", sourceUpdatedAt: "2026-12-03T00:00:00Z" }), {}),
      communityPostIngestService.upsert("e1", body({ title: "Middle", sourceUpdatedAt: "2026-12-02T00:00:00Z" }), {}),
    ]);
    const row = (await find())!;
    expect(row.title).toBe("Newer");
    expect(row.source_updated_at!.toISOString()).toBe("2026-12-03T00:00:00.000Z");
  });

  it("two concurrent first deliveries leave exactly one row", async () => {
    const results = await Promise.all([communityPostIngestService.upsert("e1", body(), {}), communityPostIngestService.upsert("e1", body(), {})]);
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    const count = await db.execute(sql`SELECT count(*)::int AS n FROM community_posts`);
    expect((count.rows[0] as { n: number }).n).toBe(1);
  });

  it("batch saves good items and reports bad ones", async () => {
    const results = await communityPostIngestService.upsertBatch([{ externalId: "e1", title: "A" }, { externalId: "e2" }]);
    expect(results.map((r) => r.outcome)).toEqual(["created", "error"]);
  });
});
