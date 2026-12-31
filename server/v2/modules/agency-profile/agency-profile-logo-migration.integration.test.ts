import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { organization } from "@shared/schema";

// Real database, S3 faked. Integration config only (npm run test:integration); written, not run.
vi.mock("../../config/s3", () => ({ s3Client: { send: vi.fn().mockResolvedValue({}) }, S3_BUCKET: "bucket" }));

import { db } from "../../config/database";
import { makeOrg, truncateAll } from "../../test/factories";
import { migrateOrgLogos } from "./agency-profile-logo-migration.service";

const SVG = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>')}`;

let org: { id: string };

const read = async () =>
  (await db.select({ logoUrl: organization.logoUrl, settings: organization.settings }).from(organization).where(eq(organization.id, org.id)))[0];

beforeEach(async () => {
  await truncateAll();
  org = await makeOrg();
  await db
    .update(organization)
    .set({ logoUrl: SVG, settings: { branding: { iconUrl: SVG, buttonColor: "#000000" }, billing: { vatNumber: "B" } } })
    .where(eq(organization.id, org.id));
});

describe("migrateOrgLogos", () => {
  it("leaves the database alone on a dry run", async () => {
    const before = await read();
    await migrateOrgLogos({ apply: false });
    expect(await read()).toEqual(before);
  });

  it("writes proxy URLs, keeps other settings and does nothing the second time", async () => {
    expect((await migrateOrgLogos({ apply: true })).converted).toHaveLength(2);
    const after = await read();
    expect(after.logoUrl).toContain("/api/v2/files/img?key=org-branding");
    expect(after.settings).toMatchObject({ branding: { buttonColor: "#000000" }, billing: { vatNumber: "B" } });
    expect((await migrateOrgLogos({ apply: true })).converted).toEqual([]);
  });
});
