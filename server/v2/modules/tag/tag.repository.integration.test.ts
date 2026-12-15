// Needs a live Postgres: run with `npm run test:integration` against the throwaway test database. Written, not run by `npm test`.
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../config/database";
import { tags } from "@shared/schema";
import { makeOrg, makeQuote, makeTransaction, makeUser, truncateAll } from "../../test/factories";
import { tagRepository } from "./tag.repository";

let quoteId: string;

beforeEach(async () => {
  await truncateAll();
  await db.delete(tags);
  const org = await makeOrg({ name: "Agency" });
  const agent = await makeUser({ orgId: org.id });
  const txn = await makeTransaction({ user_id: agent.id });
  quoteId = (await makeQuote({ transaction_id: txn.id })).id;
});

describe("tag repository reports the tags it really created", () => {
  it("addTagsToQuote returns only the new tag ids, not the ones that already existed", async () => {
    const [existing] = await db.insert(tags).values({ name: "beach", usageCount: 0 }).returning();
    const created = await tagRepository.addTagsToQuote(quoteId, ["beach", "city break"]);
    expect(created).toHaveLength(1);
    expect(created).not.toContain(existing.id);
    const all = await db.select().from(tags);
    expect(all.map((t) => t.name).sort()).toEqual(["beach", "city break"]);
  });

  it("replaceQuoteTags returns the created ids, and nothing when every tag already exists", async () => {
    const first = await tagRepository.replaceQuoteTags(quoteId, ["spa"]);
    expect(first).toHaveLength(1);
    expect(await tagRepository.replaceQuoteTags(quoteId, ["spa", "ski"])).toHaveLength(1);
    expect(await tagRepository.replaceQuoteTags(quoteId, ["spa", "ski"])).toEqual([]);
  });
});
