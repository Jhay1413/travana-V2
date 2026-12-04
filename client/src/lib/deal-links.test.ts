import { describe, expect, it } from "vitest";
import { clientlessDealPath, dealDeepLinkHref, dealTypeHref } from "./deal-links";

describe("client-less deal links", () => {
  it("opens a client-less quote in the social quote view, not the retired /quotes page", () => {
    expect(clientlessDealPath("quote", "q1")).toBe("/social-posts/quotes/q1");
    expect(dealDeepLinkHref("quote", "q1", null)).toBe("/social-posts/quotes/q1");
    expect(dealTypeHref("quote", "q1", undefined)).toBe("/social-posts/quotes/q1");
  });

  it("keeps /enquiries/:id and /bookings/:id for client-less enquiries and bookings (resolved by the deal-redirect page)", () => {
    expect(dealDeepLinkHref("enquiry", "e1", null)).toBe("/enquiries/e1");
    expect(dealDeepLinkHref("booking", "b1", "")).toBe("/bookings/b1");
  });

  it("keeps every deal that has a client on the client page layout", () => {
    expect(dealDeepLinkHref("quote", "q1", "c1")).toBe("/clients/c1?holiday=quote:q1");
    expect(dealDeepLinkHref("booking", "b1", "c1")).toBe("/clients/c1?holiday=booking:b1");
    expect(dealDeepLinkHref("enquiry", "e1", "c1")).toBe("/clients/c1?holiday=enquiry:e1");
  });

  it("encodes the id in the holiday link, and leaves a real UUID unchanged", () => {
    expect(dealDeepLinkHref("quote", "a&b=c#d", "c1")).toBe("/clients/c1?holiday=quote:a%26b%3Dc%23d");
    const id = "0b7c9e66-7425-40de-944b-e07fc1f90ae7";
    expect(dealDeepLinkHref("quote", id, "c1")).toBe(`/clients/c1?holiday=quote:${id}`);
  });
});
