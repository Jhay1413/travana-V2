import { beforeEach, describe, expect, it } from "vitest";
import { makeOrg, makeUser, truncateAll } from "../../test/factories";
import { quickRepliesRepository as repo } from "./quick-replies.repository";
import type { QuickReplyWrite } from "./quick-replies.types";

// Needs a real Postgres (`npm run test:integration`; excluded from `npm test`). Covers visibility, org isolation and the counter.

let orgA: { id: string };
let orgB: { id: string };
let ann: { id: string };
let ben: { id: string };

const write = (over: Partial<QuickReplyWrite> = {}): QuickReplyWrite => ({
  title: "Hello",
  body: "Hi {{first_name}}",
  channels: ["whatsapp"],
  visibility: "team",
  ownerUserId: ann.id,
  ...over,
});

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
  ann = await makeUser();
  ben = await makeUser();
});

describe("visibility", () => {
  it("shows team replies to everyone in the org and private ones only to their owner", async () => {
    const team = await repo.insert(orgA.id, ann.id, write({ title: "Team" }));
    const mine = await repo.insert(orgA.id, ann.id, write({ title: "Mine", visibility: "me" }));

    const forAnn = (await repo.listVisible(orgA.id, ann.id)).map((r) => r.id);
    const forBen = (await repo.listVisible(orgA.id, ben.id)).map((r) => r.id);
    expect(forAnn).toEqual(expect.arrayContaining([team.id, mine.id]));
    expect(forBen).toEqual([team.id]);
    expect(await repo.findVisibleById(orgA.id, ben.id, mine.id)).toBeNull();
    expect(await repo.update(orgA.id, ben.id, mine.id, write())).toBeNull();
    expect(await repo.delete(orgA.id, ben.id, mine.id)).toBe(false);
  });

  it("filters by channel", async () => {
    await repo.insert(orgA.id, ann.id, write({ title: "WA", channels: ["whatsapp"] }));
    await repo.insert(orgA.id, ann.id, write({ title: "Portal", channels: ["portal", "instagram"] }));
    expect((await repo.listVisible(orgA.id, ann.id, "instagram")).map((r) => r.title)).toEqual(["Portal"]);
  });
});

describe("org isolation", () => {
  it("never reads, changes or deletes another agency's reply", async () => {
    const row = await repo.insert(orgA.id, ann.id, write());
    expect(await repo.listVisible(orgB.id, ben.id)).toEqual([]);
    expect(await repo.findVisibleById(orgB.id, ben.id, row.id)).toBeNull();
    expect(await repo.update(orgB.id, ben.id, row.id, write())).toBeNull();
    expect(await repo.delete(orgB.id, ben.id, row.id)).toBe(false);
    await repo.incrementUse(orgB.id, row.id);
    expect((await repo.findVisibleById(orgA.id, ann.id, row.id))?.useCount).toBe(0);
  });
});

describe("use counter", () => {
  it("adds one per call and stamps last used", async () => {
    const row = await repo.insert(orgA.id, ann.id, write());
    await repo.incrementUse(orgA.id, row.id);
    await repo.incrementUse(orgA.id, row.id);
    const after = await repo.findVisibleById(orgA.id, ann.id, row.id);
    expect(after?.useCount).toBe(2);
    expect(after?.lastUsedAt).not.toBeNull();
  });
});
