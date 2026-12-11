// Needs a live Postgres: run with `npm run test:integration`. Written, not run by `npm test`.
import { describe, it, expect, beforeEach } from "vitest";
import { messageTemplatesRepository as repo } from "./message-templates.repository";
import { truncateAll, makeOrg } from "../../test/factories";
import type { DraftWriteFields } from "./message-templates.types";

let orgA: { id: string };
let orgB: { id: string };

const fields = (over: Partial<DraftWriteFields> = {}): DraftWriteFields => ({
  channelId: "ch1", name: "hello", baseName: "hello", version: 1, category: "UTILITY", language: "en",
  headerText: null, bodyText: "Hi {{1}} there", footerText: null, buttonText: null, details: ["first_name"],
  replacesTemplateName: null, ...over,
});

beforeEach(async () => {
  await truncateAll();
  orgA = await makeOrg();
  orgB = await makeOrg();
});

describe("messageTemplatesRepository", () => {
  it("never shows or changes another org's drafts", async () => {
    const row = await repo.insert(orgA.id, fields(), "draft", null);
    expect(await repo.listActive(orgB.id, "ch1")).toEqual([]);
    expect(await repo.findById(orgB.id, row.id)).toBeNull();
    expect(await repo.deleteDraft(orgB.id, row.id)).toBe(false);
    expect(await repo.findById(orgA.id, row.id)).not.toBeNull();
  });

  it("refuses two live names that differ only by case on one number (partial unique)", async () => {
    await repo.insert(orgA.id, fields({ name: "Hello" }), "draft", null);
    await expect(repo.insert(orgA.id, fields({ name: "hello" }), "draft", null)).rejects.toThrow();
  });

  it("lets the same name exist in another org, on another number, or once superseded", async () => {
    const first = await repo.insert(orgA.id, fields(), "live", null);
    await repo.insert(orgB.id, fields(), "draft", null);
    await repo.insert(orgA.id, fields({ channelId: "ch2" }), "draft", null);
    await repo.markSuperseded(orgA.id, [first.id]);
    await repo.insert(orgA.id, fields(), "draft", null);
    expect(await repo.listSupersededNames(orgA.id, "ch1")).toEqual(["hello"]);
  });

  it("deleteDraft only removes drafts and rejected ones", async () => {
    const live = await repo.insert(orgA.id, fields({ name: "a" }), "live", null);
    const sent = await repo.insert(orgA.id, fields({ name: "b" }), "submitted", null);
    const draft = await repo.insert(orgA.id, fields({ name: "c" }), "draft", null);
    expect(await repo.deleteDraft(orgA.id, live.id)).toBe(false);
    expect(await repo.deleteDraft(orgA.id, sent.id)).toBe(false);
    expect(await repo.deleteDraft(orgA.id, draft.id)).toBe(true);
  });

  it("removeByName frees edits that pointed at the removed template", async () => {
    await repo.insert(orgA.id, fields({ name: "hello" }), "live", null);
    const edit = await repo.insert(orgA.id, fields({ name: "hello_v2", version: 2, replacesTemplateName: "hello" }), "draft", null);
    await repo.removeByName(orgA.id, "ch1", "hello");
    expect(await repo.findActiveByName(orgA.id, "ch1", "hello")).toBeNull();
    expect((await repo.findById(orgA.id, edit.id))?.replacesTemplateName).toBeNull();
  });
});
