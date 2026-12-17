import { describe, it, expect } from "vitest";
import { joinListParam } from "@shared/community/community-list-param";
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
    expect(parseCommunityListQuery({})).toEqual({
      page: 1, pageSize: 24, when: "all", sort: "new", regions: [], dests: [], price: [], board: [], who: [], from: [], q: undefined, destination: undefined, added: "all",
    });
  });
  it("parses the feed params: comma lists, repeated keys, search alias, trimming", () => {
    const parsed = parseCommunityListQuery({
      when: "week", sort: "price", regions: "med, car,med", dests: ["Costa del Sol, Spain", "Crete"], price: "u300,1000", board: "All Inclusive",
      who: "Families,Groups", from: "Manchester,No flights", search: " sun ", page: "3", pageSize: "48",
    });
    expect(parsed).toEqual({
      page: 3, pageSize: 48, when: "week", sort: "price", regions: ["med", "car"], dests: ["Costa del Sol, Spain", "Crete"], price: ["u300", "1000"],
      board: ["All Inclusive"], who: ["Families", "Groups"], from: ["Manchester", "No flights"], q: "sun", destination: undefined, added: "all",
    });
    expect(parseCommunityListQuery({ q: "a", search: "b" }).q).toBe("a");
  });
  it("keeps a comma inside a value when it is escaped (\\,) and unescapes a backslash (\\\\), in a list or a repeated key", () => {
    const parsed = parseCommunityListQuery({ dests: "Majorca\\, Alcudia,Crete", board: "a\\\\,b", from: ["Costa del Sol\\, Spain", "Gatwick"] });
    expect(parsed.dests).toEqual(["Majorca, Alcudia", "Crete"]);
    expect(parsed.board).toEqual(["a\\", "b"]);
    expect(parsed.from).toEqual(["Costa del Sol, Spain", "Gatwick"]);
  });
  it("reads exactly what the client's joinListParam writes (round trip)", () => {
    const values = ["Majorca, Alcudia", "Crete", "a\\b", "x,\\,y"];
    expect(parseCommunityListQuery({ dests: joinListParam(values) }).dests).toEqual(values);
  });
  it("refuses unknown tab, sort, region, price bucket and audience values, and too many values", () => {
    const ok = (query: Record<string, unknown>) => listCommunityPostsSchema.safeParse({ query }).success;
    expect(ok({ when: "month" })).toBe(false);
    expect(ok({ sort: "random" })).toBe(false);
    expect(ok({ regions: "med,asia" })).toBe(false);
    expect(ok({ regions: "other" })).toBe(true);
    expect(ok({ price: "500" })).toBe(false);
    expect(ok({ who: "Everyone" })).toBe(false);
    expect(ok({ dests: Array.from({ length: 51 }, (_, i) => `d${i}`) })).toBe(false);
    expect(ok({ dests: ["x".repeat(101)] })).toBe(false);
    expect(ok({ page: "0" })).toBe(false);
    expect(ok({ pageSize: "101" })).toBe(false);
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
