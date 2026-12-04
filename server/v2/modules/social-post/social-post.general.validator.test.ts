import { describe, it, expect, vi } from "vitest";
import type { Request } from "express";
import { validate } from "../../middlewares/validation.middleware";
import {
  createGeneralPostSchema,
  deleteGeneralPostSchema,
  generalPostStatusCountsSchema,
  listGeneralPostsSchema,
  parseGeneralCountsQuery,
  parseGeneralListQuery,
  presignGeneralPostImagesSchema,
  updateSocialPostSchema,
} from "./social-post.validator";

const ID = "3f2b8c1e-6a4d-4b1e-9c7a-2d5e8f0a1b3c";

async function run(schema: Parameters<typeof validate>[0], req: Partial<Request>) {
  const next = vi.fn();
  await validate(schema)(req as Request, {} as never, next);
  return next.mock.calls[0]?.[0] as { statusCode?: number; message?: string } | undefined;
}

describe("createGeneralPostSchema", () => {
  it("accepts an empty body, a title, a post, or both", async () => {
    for (const body of [{}, { title: "Spring" }, { post: "Hello" }, { title: "a", post: "b" }]) {
      expect(await run(createGeneralPostSchema, { body })).toBeUndefined();
    }
  });
  it.each([[{ quote_id: ID }], [{ org_id: ID }], [{ onlySocialsId: "x" }], [{ title: "x".repeat(201) }], [{ post: 5 }]])("rejects %j", async (body) => {
    expect((await run(createGeneralPostSchema, { body }))?.statusCode).toBe(400);
  });
});

describe("PATCH accepts the internal name", () => {
  it("allows title and rejects an over-long one", async () => {
    expect(await run(updateSocialPostSchema, { params: { id: ID }, body: { title: "Name" } })).toBeUndefined();
    expect((await run(updateSocialPostSchema, { params: { id: ID }, body: { title: "x".repeat(201) } }))?.statusCode).toBe(400);
  });
});

describe("general list query", () => {
  it("applies defaults", () => {
    expect(parseGeneralListQuery({})).toEqual({ page: 0, limit: 24 });
  });
  it("coerces numbers and keeps status, search and the date range", () => {
    expect(parseGeneralListQuery({ page: "2", limit: "10", status: "scheduled", search: "sale", from: "2027-01-01T00:00:00Z", to: "2027-02-01T00:00:00Z" })).toEqual({
      page: 2, limit: 10, status: "scheduled", search: "sale", from: "2027-01-01T00:00:00Z", to: "2027-02-01T00:00:00Z",
    });
  });
  it.each([
    [{ status: "not_generated" }], [{ status: "bogus" }], [{ limit: "0" }], [{ limit: "101" }], [{ page: "-1" }], [{ from: "yesterday" }],
  ])("rejects %j with 400", async (query) => {
    expect((await run(listGeneralPostsSchema, { query: query as never }))?.statusCode).toBe(400);
  });
  it("the counts query takes only search and the date range", async () => {
    expect(parseGeneralCountsQuery({ search: "x", status: "draft", limit: "5" })).toEqual({ search: "x" });
    expect(await run(generalPostStatusCountsSchema, { query: { search: "x" } as never })).toBeUndefined();
    expect((await run(generalPostStatusCountsSchema, { query: { to: "nope" } as never }))?.statusCode).toBe(400);
  });
});

describe("presignGeneralPostImagesSchema", () => {
  const file = { filename: "a.jpg", contentType: "image/jpeg", size: 1000 };
  it("accepts images up to 20 MB", async () => {
    expect(await run(presignGeneralPostImagesSchema, { body: { files: [file, { ...file, contentType: "image/webp", size: 20 * 1024 * 1024 }] } })).toBeUndefined();
  });
  it.each([
    ["video", { ...file, contentType: "video/mp4" }],
    ["svg", { ...file, contentType: "image/svg+xml" }],
    ["pdf", { ...file, contentType: "application/pdf" }],
    ["too big", { ...file, size: 20 * 1024 * 1024 + 1 }],
    ["zero size", { ...file, size: 0 }],
    ["no size", { filename: "a.jpg", contentType: "image/png" }],
    ["no name", { ...file, filename: "" }],
  ])("rejects %s", async (_n, f) => {
    expect((await run(presignGeneralPostImagesSchema, { body: { files: [f] } }))?.statusCode).toBe(400);
  });
  it("needs 1 to 10 files", async () => {
    expect((await run(presignGeneralPostImagesSchema, { body: { files: [] } }))?.statusCode).toBe(400);
    expect((await run(presignGeneralPostImagesSchema, { body: { files: Array.from({ length: 11 }, () => file) } }))?.statusCode).toBe(400);
  });
});

describe("deleteGeneralPostSchema", () => {
  it("accepts a uuid id and refuses anything else", () => {
    expect(deleteGeneralPostSchema.safeParse({ params: { id: "3f2b8a52-6c1e-4d0e-9a3b-0c5d7e8f9a10" } }).success).toBe(true);
    expect(deleteGeneralPostSchema.safeParse({ params: { id: "general" } }).success).toBe(false);
  });
});
