import { describe, expect, it } from "vitest";
import { addDisabledReason, addedOpenLink, addResultLink, addResultToasts } from "./add-result";
import type { AddToSocialResult } from "../types";

const base: AddToSocialResult = { postId: "deal-1", quoteId: "quote-1", alreadyAdded: false, generationFailed: false, warnings: [] };

describe("addResultLink", () => {
  it("opens the quote when there is one", () => {
    expect(addResultLink(base)).toBe("/social-posts?scheduleQuote=quote-1");
  });
  it("falls back to the legacy general post", () => {
    expect(addResultLink({ postId: "deal-1", quoteId: null })).toBe("/social-posts?schedule=deal-1");
  });
});

describe("addedOpenLink", () => {
  it("prefers the quote over the legacy post", () => {
    expect(addedOpenLink({ addedQuoteId: "q", addedPostId: "p" })).toBe("/social-posts?scheduleQuote=q");
  });
  it("uses the legacy post when there is no quote", () => {
    expect(addedOpenLink({ addedQuoteId: null, addedPostId: "p" })).toBe("/social-posts?schedule=p");
  });
  it("is null when not added", () => {
    expect(addedOpenLink({ addedQuoteId: null, addedPostId: null })).toBeNull();
  });
});

describe("addDisabledReason", () => {
  it("blocks Add without a travel date", () => {
    expect(addDisabledReason({ travelDate: null })).toBe("No travel date");
  });
  it("allows Add with one", () => {
    expect(addDisabledReason({ travelDate: "2027-03-14" })).toBeNull();
  });
});

describe("addResultToasts", () => {
  it("is empty for a clean add", () => {
    expect(addResultToasts(base)).toEqual([]);
  });
  it("shows already added and generation failure notices", () => {
    expect(addResultToasts({ ...base, alreadyAdded: true })[0].title).toBe("Already added");
    expect(addResultToasts({ ...base, generationFailed: true })[0].variant).toBe("destructive");
    expect(addResultToasts({ ...base, generationFailed: true })[0].description).toContain("check it before scheduling");
  });
  it("adds a toast carrying the server warnings", () => {
    const toasts = addResultToasts({ ...base, warnings: ["Tour operator X isn't in your list, so it was left blank", " "] });
    expect(toasts).toHaveLength(1);
    expect(toasts[0].description).toBe("Tour operator X isn't in your list, so it was left blank");
  });
  it("shows both notice and warnings", () => {
    expect(addResultToasts({ ...base, generationFailed: true, warnings: ["w"] })).toHaveLength(2);
  });
});
