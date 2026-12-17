import { describe, it, expect } from "vitest";
import { parseBatchItem, parseCommunityPostBody, stripHtml, upsertCommunityPostSchema, batchCommunityPostSchema } from "./community-post-ingest.validator";

describe("stripHtml", () => {
  it("removes tags, scripts and entities", () => {
    expect(stripHtml("<b>Hot</b> <script>alert(1)</script>deal &amp; more&nbsp;<i>now</i>")).toBe("Hot deal & more now");
    expect(stripHtml("&lt;img src=x&gt;")).toBe("img src=x");
  });
});

describe("parseCommunityPostBody", () => {
  it("cleans and normalises a full delivery", () => {
    const out = parseCommunityPostBody({
      title: "  <b>Costa</b> Escape ", destination: "Spain", nights: 7, travelDate: "2027-06-01", price: 499, priceBasis: "pp", currency: "gbp",
      dealUrl: "https://example.com/d", hashtags: ["#Sun", "Sun", "<i>Sea</i>"], images: ["https://x.test/a.jpg", "https://x.test/a.jpg"],
      sourceUpdatedAt: "2026-12-01T10:00:00Z",
    });
    expect(out).toMatchObject({ title: "Costa Escape", destination: "Spain", price: "499.00", currency: "GBP", hashtags: ["Sun", "Sea"], images: ["https://x.test/a.jpg"], subtitle: null, nights: 7 });
    expect(out.sourceUpdatedAt).toEqual(new Date("2026-12-01T10:00:00Z"));
  });
  it("defaults: GBP, no images, no hashtags", () => {
    expect(parseCommunityPostBody({ title: "T" })).toMatchObject({ currency: "GBP", images: [], hashtags: [], price: null, travelDate: null });
  });
  it("takes the optional card fields (hook, caption, whoFor, holidayType) and defaults them to null", () => {
    expect(parseCommunityPostBody({ title: "T" })).toMatchObject({ hook: null, caption: null, whoFor: null, holidayType: null });
    expect(parseCommunityPostBody({ title: "T", hook: "<b>Hot deal</b>", caption: "Nice  resort", whoFor: "Adults only", holidayType: "Cruise Package" })).toMatchObject({
      hook: "Hot deal", caption: "Nice resort", whoFor: "Adults only", holidayType: "Cruise Package",
    });
    expect(() => parseCommunityPostBody({ title: "T", hook: "x".repeat(41) })).toThrow();
    expect(() => parseCommunityPostBody({ title: "T", caption: "x".repeat(501) })).toThrow();
    expect(() => parseCommunityPostBody({ title: "T", whoFor: "Anyone" })).toThrow();
  });
  it("measures the hook after stripping HTML and entities", () => {
    expect(parseCommunityPostBody({ title: "T", hook: "<b>Sale</b> &amp; more &lt;now&gt;" }).hook).toBe("Sale & more now");
    expect(parseCommunityPostBody({ title: "T", hook: "&amp;".repeat(30) }).hook).toBe("&".repeat(30));
    expect(parseCommunityPostBody({ title: "T", hook: "<i></i>" }).hook).toBeNull();
    expect(() => parseCommunityPostBody({ title: "T", hook: `<b>${"x".repeat(41)}</b>` })).toThrow();
    expect(() => parseCommunityPostBody({ title: "T", hook: "x".repeat(161) })).toThrow();
  });
  it("rejects unknown keys, missing/blank title, bad dates, non-https urls and too many images", () => {
    expect(() => parseCommunityPostBody({ title: "T", post: "text" })).toThrow();
    expect(() => parseCommunityPostBody({})).toThrow();
    expect(() => parseCommunityPostBody({ title: "<p></p>" })).toThrow();
    expect(() => parseCommunityPostBody({ title: "T", travelDate: "2027-02-30" })).toThrow();
    expect(() => parseCommunityPostBody({ title: "T", images: ["http://x.test/a.jpg"] })).toThrow();
    expect(() => parseCommunityPostBody({ title: "T", dealUrl: "javascript:alert(1)" })).toThrow();
    expect(() => parseCommunityPostBody({ title: "T", images: Array.from({ length: 11 }, (_, i) => `https://x.test/${i}.jpg`) })).toThrow();
    expect(() => parseCommunityPostBody({ title: "T", priceBasis: "each" })).toThrow();
  });
});

describe("request schemas", () => {
  it("checks the externalId param", () => {
    expect(upsertCommunityPostSchema.safeParse({ params: { externalId: "abc-1.2" }, body: { title: "T" } }).success).toBe(true);
    expect(upsertCommunityPostSchema.safeParse({ params: { externalId: "a b/c" }, body: { title: "T" } }).success).toBe(false);
  });
  it("limits a batch to 1-50 items", () => {
    expect(batchCommunityPostSchema.safeParse({ body: { items: [] } }).success).toBe(false);
    expect(batchCommunityPostSchema.safeParse({ body: { items: Array(51).fill({}) } }).success).toBe(false);
    expect(batchCommunityPostSchema.safeParse({ body: { items: Array(50).fill({}) } }).success).toBe(true);
  });
});

describe("parseBatchItem", () => {
  it("splits externalId from the body", () => {
    const r = parseBatchItem({ externalId: "e1", title: "T" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.externalId).toBe("e1");
  });
  it("reports a bad item without throwing", () => {
    expect(parseBatchItem({ title: "T" })).toMatchObject({ ok: false, externalId: null });
    expect(parseBatchItem({ externalId: "e1", title: "T", extra: 1 })).toMatchObject({ ok: false, externalId: "e1" });
    expect(parseBatchItem("nope")).toMatchObject({ ok: false });
  });
});
