import { describe, it, expect, vi } from "vitest";
import type { Request } from "express";
import { validate } from "../../middlewares/validation.middleware";
import { parseAccountIdsField, scheduleMediaSchema, updateSocialPostSchema } from "./social-post.validator";

const ID = "3f2b8c1e-6a4d-4b1e-9c7a-2d5e8f0a1b3c";

async function run(schema: Parameters<typeof validate>[0], req: Partial<Request>) {
  const next = vi.fn();
  await validate(schema)(req as Request, {} as never, next);
  return next.mock.calls[0]?.[0] as { statusCode?: number; message?: string } | undefined;
}

describe("updateSocialPostSchema (PATCH /social-posts/:id)", () => {
  it("accepts post and accountIds", async () => {
    expect(await run(updateSocialPostSchema, { params: { id: ID }, body: { post: "x", accountIds: [1, 2] } })).toBeUndefined();
    expect(await run(updateSocialPostSchema, { params: { id: ID }, body: {} })).toBeUndefined();
  });

  it.each([
    ["onlySocialsId", { onlySocialsId: "evil" }],
    ["quote_id", { quote_id: ID }],
    ["postSchedule", { postSchedule: "2020-01-01" }],
    ["id", { id: ID }],
  ])("rejects an unknown key (%s) with 400", async (_k, body) => {
    const err = await run(updateSocialPostSchema, { params: { id: ID }, body });
    expect(err?.statusCode).toBe(400);
  });

  it.each([[[]], [["a"]], [[1.5]], [[-1]], [[0]]])("rejects bad accountIds %j", async (accountIds) => {
    expect((await run(updateSocialPostSchema, { params: { id: ID }, body: { accountIds } }))?.statusCode).toBe(400);
  });

  it("accepts a well-formed postScheduleLocal", async () => {
    expect(await run(updateSocialPostSchema, { params: { id: ID }, body: { post: "x", postScheduleLocal: "2026-12-01T09:30" } })).toBeUndefined();
  });

  it.each(["2026-12-01", "2026-12-01 09:30", "2026-12-01T9:30", "2026-12-01T09:30:00", "2026-12-01T24:00", "2026-12-01T09:60", "soon", ""])(
    "rejects a malformed postScheduleLocal %j",
    async (postScheduleLocal) => {
      expect((await run(updateSocialPostSchema, { params: { id: ID }, body: { post: "x", postScheduleLocal } }))?.statusCode).toBe(400);
    },
  );

  it("rejects a non-string post", async () => {
    expect((await run(updateSocialPostSchema, { params: { id: ID }, body: { post: 5 } }))?.statusCode).toBe(400);
  });
});

describe("scheduleMediaSchema accountIds (multipart JSON string)", () => {
  const body = (accountIds?: string) => ({ postSchedule: "x", ...(accountIds === undefined ? {} : { accountIds }) });

  it("accepts a missing field and a valid JSON int array", async () => {
    expect(await run(scheduleMediaSchema, { body: body() })).toBeUndefined();
    expect(await run(scheduleMediaSchema, { body: body("[81085,7]") })).toBeUndefined();
  });

  it.each(["[]", "not json", "[\"a\"]", "[1.2]", "{\"a\":1}", "[0]", "[-3]"])("rejects %s with 400", async (raw) => {
    const err = await run(scheduleMediaSchema, { body: body(raw) });
    expect(err?.statusCode).toBe(400);
  });
});

describe("parseAccountIdsField", () => {
  it("parses a JSON array and tolerates absence", () => {
    expect(parseAccountIdsField("[1,2]")).toEqual([1, 2]);
    expect(parseAccountIdsField(undefined)).toBeUndefined();
    expect(parseAccountIdsField("")).toBeUndefined();
    expect(parseAccountIdsField("garbage")).toBeUndefined();
  });
});

describe("updateSocialPostSchema postImages (the draft's photo list)", () => {
  const ok = [{ url: "/api/v2/files/img?key=a", selected: true }, { url: "https://cdn.test/b.jpg", selected: false }];

  it("accepts an ordered list, alone or with the text", async () => {
    expect(await run(updateSocialPostSchema, { params: { id: ID }, body: { postImages: ok } })).toBeUndefined();
    expect(await run(updateSocialPostSchema, { params: { id: ID }, body: { post: "x", postImages: [] } })).toBeUndefined();
  });

  it.each([
    ["a missing selected flag", [{ url: "/a" }]],
    ["an empty url", [{ url: "", selected: true }]],
    ["an extra key", [{ url: "/a", selected: true, evil: 1 }]],
    ["a duplicate url", [{ url: "/a", selected: true }, { url: "/a", selected: false }]],
    ["more than 60 photos", Array.from({ length: 61 }, (_, i) => ({ url: `/${i}`, selected: true }))],
  ])("rejects %s with 400", async (_name, postImages) => {
    expect((await run(updateSocialPostSchema, { params: { id: ID }, body: { postImages } }))?.statusCode).toBe(400);
  });
});

describe("updateSocialPostSchema postImagesBaselineCover", () => {
  const list = [{ url: "/a", selected: true }];

  it("accepts a url, null (no cover at load) or nothing", async () => {
    for (const postImagesBaselineCover of ["/a", null, undefined]) {
      expect(await run(updateSocialPostSchema, { params: { id: ID }, body: { postImages: list, postImagesBaselineCover } })).toBeUndefined();
    }
  });

  it.each([[""], [5], ["x".repeat(4001)]])("rejects %p with 400", async (postImagesBaselineCover) => {
    expect((await run(updateSocialPostSchema, { params: { id: ID }, body: { postImages: list, postImagesBaselineCover } }))?.statusCode).toBe(400);
  });
});
