import { describe, it, expect } from "vitest";
import {
  dealFinderListValidator,
  dealFinderPostBodySchema,
  dealFinderPresignValidator,
  dealFinderUpdateValidator,
  parseDealFinderListQuery,
  parseDealFinderPostBody,
} from "./deal-finder.validator";

const good = () => ({ deal: { title: "Costa Escape" }, images: [], formValues: { quoteTitle: "Costa Escape" } });
const withDeal = (deal: Record<string, unknown>) => ({ ...good(), deal: { title: "Costa", ...deal } });

describe("deal finder post body", () => {
  it("applies the defaults and cleans the deal", () => {
    const parsed = parseDealFinderPostBody(good());
    expect(parsed.deal).toEqual({
      title: "Costa Escape", subtitle: null, destination: null, country: null, hotelName: null, tourOperator: null,
      departureAirport: null, boardBasis: null, nights: null, travelDate: null, price: null, priceBasis: null,
      currency: "GBP", dealUrl: null, hashtags: [], hook: null, caption: null, whoFor: null, holidayType: null,
    });
    expect(parsed.images).toEqual([]);
  });

  it("takes the card fields: hook up to 40, caption up to 500, a known audience, the holiday type name", () => {
    const parsed = parseDealFinderPostBody(withDeal({ hook: " <b>Price drop</b> ", caption: "Lovely  <i>resort</i>", whoFor: "Adults only", holidayType: "Cruise Package" }));
    expect(parsed.deal).toMatchObject({ hook: "Price drop", caption: "Lovely resort", whoFor: "Adults only", holidayType: "Cruise Package" });
    expect(() => parseDealFinderPostBody(withDeal({ hook: "x".repeat(41) }))).toThrow();
    expect(() => parseDealFinderPostBody(withDeal({ caption: "x".repeat(501) }))).toThrow();
    expect(() => parseDealFinderPostBody(withDeal({ whoFor: "Everyone" }))).toThrow();
    expect(parseDealFinderPostBody(withDeal({ hook: "x".repeat(40), caption: "x".repeat(500) })).deal.hook).toHaveLength(40);
    expect(parseDealFinderPostBody(withDeal({ hook: "  ", whoFor: null })).deal).toMatchObject({ hook: null, whoFor: null });
  });

  it("measures the hook after stripping HTML and entities (a long raw string that is short as text is fine; 41 characters of text is not)", () => {
    expect(parseDealFinderPostBody(withDeal({ hook: "<b>Sale</b> &amp; more &lt;now&gt;" })).deal.hook).toBe("Sale & more now");
    expect(parseDealFinderPostBody(withDeal({ hook: "&amp;".repeat(30) })).deal.hook).toBe("&".repeat(30));
    expect(parseDealFinderPostBody(withDeal({ hook: "<script>alert(1)</script><i></i>" })).deal.hook).toBeNull();
    expect(() => parseDealFinderPostBody(withDeal({ hook: `<b>${"x".repeat(41)}</b>` }))).toThrow();
    expect(() => parseDealFinderPostBody(withDeal({ hook: "x".repeat(161) }))).toThrow();
  });

  it("strips HTML from text, formats the price to two places, upper-cases the currency, cleans hashtags", () => {
    const parsed = parseDealFinderPostBody(
      withDeal({ title: "<b>Costa</b> &amp; Sun", price: 499.5, priceBasis: "pp", currency: "eur", hashtags: ["#sun", "sun", "##fun", ""], travelDate: "2027-06-01", nights: 7 }),
    );
    expect(parsed.deal).toMatchObject({ title: "Costa & Sun", price: "499.50", priceBasis: "pp", currency: "EUR", hashtags: ["sun", "fun"], travelDate: "2027-06-01", nights: 7 });
  });

  it.each([
    ["an empty title", withDeal({ title: "<i></i>" })],
    ["a title over 200 characters", withDeal({ title: "x".repeat(201) })],
    ["a non-https deal link", withDeal({ dealUrl: "http://example.com" })],
    ["a javascript deal link", withDeal({ dealUrl: "javascript:alert(1)" })],
    ["a travel date that is not real", withDeal({ travelDate: "2027-02-30" })],
    ["a travel date in the wrong format", withDeal({ travelDate: "01/06/2027" })],
    ["nights 0", withDeal({ nights: 0 })],
    ["a negative price", withDeal({ price: -1 })],
    ["a price over the limit", withDeal({ price: 100_000_000 })],
    ["a bad price basis", withDeal({ priceBasis: "each" })],
    ["a 2-letter currency", withDeal({ currency: "GB" })],
    ["31 hashtags", withDeal({ hashtags: Array.from({ length: 31 }, (_, i) => `t${i}`) })],
    ["an unknown deal key", withDeal({ rating: 5 })],
    ["an unknown top-level key", { ...good(), status: "hidden" }],
    ["no formValues", { deal: { title: "T" }, images: [] }],
    ["no images list", { deal: { title: "T" }, formValues: {} }],
  ])("refuses %s", (_label, body) => {
    expect(dealFinderPostBodySchema.safeParse(body).success).toBe(false);
  });

  it("images: accepts our proxy URL and http(s), de-duplicates, keeps order; refuses data:, javascript:, relative paths and more than 10", () => {
    const proxy = "/api/v2/files/img?key=community-posts%2Fuploads%2Fu1%2Fa.jpg";
    const parsed = parseDealFinderPostBody({ ...good(), images: [proxy, "https://cdn.test/a.jpg", "http://cdn.test/b.jpg", proxy] });
    expect(parsed.images).toEqual([proxy, "https://cdn.test/a.jpg", "http://cdn.test/b.jpg"]);
    for (const bad of ["data:image/png;base64,AAAA", "javascript:alert(1)", "/uploads/a.png", "ftp://x/a.jpg", "not a url"]) {
      expect(dealFinderPostBodySchema.safeParse({ ...good(), images: [bad] }).success, bad).toBe(false);
    }
    expect(dealFinderPostBodySchema.safeParse({ ...good(), images: Array.from({ length: 11 }, (_, i) => `https://cdn.test/${i}.jpg`) }).success).toBe(false);
  });

  it("formValues: at most 64 KB of JSON", () => {
    expect(dealFinderPostBodySchema.safeParse({ ...good(), formValues: { note: "x".repeat(60 * 1024) } }).success).toBe(true);
    expect(dealFinderPostBodySchema.safeParse({ ...good(), formValues: { note: "x".repeat(65 * 1024) } }).success).toBe(false);
  });

  it("the update validator needs a uuid id", () => {
    expect(dealFinderUpdateValidator.safeParse({ params: { id: "nope" }, body: good() }).success).toBe(false);
    expect(dealFinderUpdateValidator.safeParse({ params: { id: "8f14e45f-ceea-4d12-9c66-0b7a2f6a1b11" }, body: good() }).success).toBe(true);
  });
});

describe("deal finder list query", () => {
  it("defaults to page 1, 24 per page, owner all", () => {
    expect(parseDealFinderListQuery({})).toEqual({
      page: 1, pageSize: 24, when: "all", sort: "new", regions: [], dests: [], price: [], board: [], who: [], from: [], q: undefined, destination: undefined, owner: "all",
    });
  });
  it("parses and trims, with the same feed params as the staff feed", () => {
    expect(parseDealFinderListQuery({ page: "2", pageSize: "10", search: " sun ", destination: " Spain ", owner: "mine", when: "today", regions: "lodge,cruise", sort: "soon" })).toEqual({
      page: 2, pageSize: 10, q: "sun", destination: "Spain", owner: "mine", when: "today", sort: "soon", regions: ["lodge", "cruise"],
      dests: [], price: [], board: [], who: [], from: [],
    });
    expect(dealFinderListValidator.safeParse({ query: { regions: "mars" } }).success).toBe(false);
  });
  it("refuses pageSize over 100, an unknown owner and page 0", () => {
    expect(dealFinderListValidator.safeParse({ query: { pageSize: "101" } }).success).toBe(false);
    expect(dealFinderListValidator.safeParse({ query: { owner: "everyone" } }).success).toBe(false);
    expect(dealFinderListValidator.safeParse({ query: { page: "0" } }).success).toBe(false);
  });
});

describe("deal finder presign body", () => {
  const file = { filename: "a.jpg", contentType: "image/jpeg", size: 1024 };
  it("takes 1 to 10 image files", () => {
    expect(dealFinderPresignValidator.safeParse({ body: { files: [file] } }).success).toBe(true);
    expect(dealFinderPresignValidator.safeParse({ body: { files: [] } }).success).toBe(false);
    expect(dealFinderPresignValidator.safeParse({ body: { files: Array.from({ length: 11 }, () => file) } }).success).toBe(false);
  });
  it("refuses a non-image content type", () => {
    expect(dealFinderPresignValidator.safeParse({ body: { files: [{ filename: "a.svg", contentType: "image/svg+xml", size: 10 }] } }).success).toBe(false);
  });
  it("requires a size, positive and at most 10 MB", () => {
    const { size: _size, ...noSize } = file;
    expect(dealFinderPresignValidator.safeParse({ body: { files: [noSize] } }).success).toBe(false);
    expect(dealFinderPresignValidator.safeParse({ body: { files: [{ ...file, size: 0 }] } }).success).toBe(false);
    expect(dealFinderPresignValidator.safeParse({ body: { files: [{ ...file, size: 1.5 }] } }).success).toBe(false);
    expect(dealFinderPresignValidator.safeParse({ body: { files: [{ ...file, size: 10 * 1024 * 1024 }] } }).success).toBe(true);
    expect(dealFinderPresignValidator.safeParse({ body: { files: [{ ...file, size: 10 * 1024 * 1024 + 1 }] } }).success).toBe(false);
  });
});
