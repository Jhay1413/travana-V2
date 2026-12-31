import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { organization } from "@shared/schema";
import { db } from "../../config/database";
import { makeOrg, truncateAll } from "../../test/factories";
import { agencyProfileRepository as repo } from "./agency-profile.repository";

// The REAL jsonb merge SQL. Integration config only (npm run test:integration); written, not run.

let org: { id: string };
let other: { id: string };

const settingsOf = async (id: string) =>
  (await db.select({ settings: organization.settings }).from(organization).where(eq(organization.id, id)))[0].settings;

beforeEach(async () => {
  await truncateAll();
  org = await makeOrg();
  other = await makeOrg();
  await db
    .update(organization)
    .set({ settings: { profile: { phone: "1", atol: "A" }, billing: { vatNumber: "B" }, social: "junk" } })
    .where(eq(organization.id, org.id));
});

describe("agencyProfileRepository.save", () => {
  it("merges each section key by key and leaves other keys and agencies alone", async () => {
    const before = await settingsOf(other.id);
    await repo.save(org.id, {
      columns: { name: "New name", brandColor: "#000000" },
      sections: {
        profile: { phone: "2", tagline: null },
        branding: { hubThemeEnabled: true },
        social: { facebook: "https://facebook.com/a" },
      },
    });

    expect(await settingsOf(org.id)).toEqual({
      profile: { phone: "2", atol: "A", tagline: null },
      branding: { hubThemeEnabled: true },
      social: { facebook: "https://facebook.com/a" },
      billing: { vatNumber: "B" },
    });
    expect(await repo.findByOrgId(org.id)).toMatchObject({ name: "New name", brandColor: "#000000" });
    expect(await settingsOf(other.id)).toEqual(before);
  });

  it("rolls the whole save back when the slug is taken", async () => {
    const taken = (await repo.findByOrgId(other.id))!.slug;
    await expect(
      repo.save(org.id, { columns: { slug: taken }, sections: { profile: { phone: "9" } } }),
    ).rejects.toThrow();
    expect((await settingsOf(org.id)) as object).toMatchObject({ profile: { phone: "1" } });
  });
});

describe("agencyProfileRepository.replaceImage", () => {
  const read = async () =>
    (await db.select({ logoUrl: organization.logoUrl, settings: organization.settings }).from(organization).where(eq(organization.id, org.id)))[0];

  it("swaps a logo or icon only while the stored value is unchanged", async () => {
    await db.update(organization).set({ logoUrl: "data:a", settings: { branding: { iconUrl: "data:b", buttonColor: "#000000" } } }).where(eq(organization.id, org.id));

    expect(await repo.replaceImage(org.id, "logo", "data:old", "/new-logo")).toBe(false);
    expect(await repo.replaceImage(org.id, "icon", "data:old", "/new-icon")).toBe(false);
    expect((await read()).logoUrl).toBe("data:a");

    expect(await repo.replaceImage(org.id, "logo", "data:a", "/new-logo")).toBe(true);
    expect(await repo.replaceImage(org.id, "icon", "data:b", "/new-icon")).toBe(true);
    expect(await read()).toEqual({ logoUrl: "/new-logo", settings: { branding: { iconUrl: "/new-icon", buttonColor: "#000000" } } });
  });
});
