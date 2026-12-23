import { describe, it, expect, beforeEach, vi } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "../../config/database";

// No photo is downloaded or uploaded, and the catalogue is not touched: this file is about the post upsert.
vi.mock("../community-post-ingest/community-post-ingest.images", () => ({
  copyCommunityImages: vi.fn(async (_id: string, urls: string[]) => urls.map((u) => ({ url: `/stored/${u.split("/").pop()}`, sourceUrl: u }))),
  deleteCommunityImages: vi.fn(async () => undefined),
}));
vi.mock("../json-mapper/json-mapper.service", () => ({
  jsonMapperService: {
    mapJsonToIds: vi.fn(async () => ({
      countryId: "", destinationId: "", resortId: "", accommodationId: "", boardBasisId: "", tourOperatorId: "",
      outboundDepartAirportId: "", outboundArriveAirportId: "", inboundDepartAirportId: "", inboundArriveAirportId: "", warnings: [],
    })),
  },
}));
vi.mock("../../settings/package-type/package-type.service", () => ({
  packageTypeSettingsService: { findByName: vi.fn(async (name: string) => ({ id: "00000000-0000-0000-0000-000000000001", name })) },
}));

import { COMMUNITY_POST_SOURCE_JSON_IMPORT } from "@shared/schema";
import { communityPostIngestRepository } from "../community-post-ingest/community-post-ingest.repository";
import { AKOYA_DEAL } from "./community-post-import.fixtures";
import { communityPostImportService } from "./community-post-import.service";

const EXTERNAL_ID = "easyjet-holidays:grrh0136:2028-09-23:ncl:7n";
const find = () => communityPostIngestRepository.findBySourceExternalId(COMMUNITY_POST_SOURCE_JSON_IMPORT, EXTERNAL_ID);
const withFlightTime = (departs: string) => ({
  ...AKOYA_DEAL,
  flights: { ...(AKOYA_DEAL.flights as object), outbound: { ...((AKOYA_DEAL.flights as { outbound: object }).outbound), departs } },
});

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "community_posts" CASCADE`);
});

describe("JSON import upsert (DB)", () => {
  it("creates the post with the full form, then updates (never duplicates) on a re-import", async () => {
    const first = await communityPostImportService.importDeals([AKOYA_DEAL], "admin1");
    expect(first.results[0].outcome).toBe("created");
    const created = (await find())!;
    expect(created).toMatchObject({ source: "json-import", title: "Akoya Sanctuary Suites", price: "1828.00", price_basis: "total", status: "active", source_updated_at: null });
    expect(created.images).toHaveLength(10);
    expect(created.form_values).toMatchObject({ price: 1828, pricePerPerson: 914, outboundFlightNumber: "EZY5633", inboundFlightNumber: "EZY5634", roomType: "Bohemian Double Room" });

    const again = await communityPostImportService.importDeals([AKOYA_DEAL], "admin1");
    expect(again.results[0].outcome).toBe("updated");
    const rows = await db.execute(sql`SELECT count(*)::int AS n FROM community_posts`);
    expect((rows.rows[0] as { n: number }).n).toBe(1);
    // Nothing changed: agencies are not warned.
    expect((await find())!.content_updated_at.getTime()).toBe(created.content_updated_at.getTime());
  });

  it("counts a change to only the form (a flight time) as a content change", async () => {
    await communityPostImportService.importDeals([AKOYA_DEAL], "admin1");
    const before = (await find())!;
    await new Promise((r) => setTimeout(r, 15));
    await communityPostImportService.importDeals([withFlightTime("08:10")], "admin1");
    const after = (await find())!;
    expect(after.form_values).toMatchObject({ outboundDepartTime: "08:10" });
    expect(after.content_updated_at.getTime()).toBeGreaterThan(before.content_updated_at.getTime());
  });

  it("brings a withdrawn post back on a re-import", async () => {
    await communityPostImportService.importDeals([AKOYA_DEAL], "admin1");
    await communityPostIngestRepository.withdraw(COMMUNITY_POST_SOURCE_JSON_IMPORT, EXTERNAL_ID);
    expect((await find())!.status).toBe("withdrawn");
    await communityPostImportService.importDeals([AKOYA_DEAL], "admin1");
    expect((await find())!).toMatchObject({ status: "active", withdrawn_at: null });
  });
});
