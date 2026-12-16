import { describe, it, expect } from "vitest";
import { adminSetCommunityPostStatusSchema, communityPostIdSchema, listCommunityPostsSchema, parseCommunityListQuery } from "./community-post.validator";

const ID = "3f2b8c0e-5a4d-4c1e-9a53-0f6a9d1b7e21";

describe("community post validators", () => {
  it("accepts a valid list query and rejects bad values", () => {
    expect(listCommunityPostsSchema.safeParse({ query: { page: "1", pageSize: "24", added: "added" } }).success).toBe(true);
    expect(listCommunityPostsSchema.safeParse({ query: { added: "maybe" } }).success).toBe(false);
    expect(listCommunityPostsSchema.safeParse({ query: { pageSize: "500" } }).success).toBe(false);
    expect(listCommunityPostsSchema.safeParse({ query: { page: "0" } }).success).toBe(false);
  });
  it("applies defaults when parsing", () => {
    expect(parseCommunityListQuery({})).toEqual({ page: 1, pageSize: 24, search: undefined, destination: undefined, added: "all" });
  });
  it("requires a uuid id", () => {
    expect(communityPostIdSchema.safeParse({ params: { id: ID } }).success).toBe(true);
    expect(communityPostIdSchema.safeParse({ params: { id: "x" } }).success).toBe(false);
  });
  it("lets a Super Admin set only active or hidden", () => {
    expect(adminSetCommunityPostStatusSchema.safeParse({ params: { id: ID }, body: { status: "hidden" } }).success).toBe(true);
    expect(adminSetCommunityPostStatusSchema.safeParse({ params: { id: ID }, body: { status: "withdrawn" } }).success).toBe(false);
    expect(adminSetCommunityPostStatusSchema.safeParse({ params: { id: ID }, body: { status: "active", x: 1 } }).success).toBe(false);
  });
});
