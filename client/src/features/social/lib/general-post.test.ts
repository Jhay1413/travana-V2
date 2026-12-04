import { describe, expect, it } from "vitest";
import type { EnrichedQuote } from "@/features/quote/types";
import type { GeneralPostItem } from "../api/social-post.api";
import {
  buildBoardItems,
  buildCreateGeneralPayload,
  calendarCountsLine,
  canDeleteGeneralPost,
  generalEmptyReason,
  generalItemToDeal,
  generalPostCover,
  generalPostName,
  generalPostStatus,
  isGeneralDeal,
  isNewGeneralDeal,
  mergeStatusCounts,
  newGeneralDeal,
} from "./general-post";

function item(over: Partial<GeneralPostItem> = {}): GeneralPostItem {
  return {
    id: "g1", title: "", post: "", post_images: null, onlySocialsId: null, postSchedule: null,
    only_socials_targets: null, created_at: "2026-12-01T10:00:00Z", created_by: "u1", creator_name: "Ann",
    branch_id: "b1", branch_name: "Shop", isGeneralPost: true, status: "draft", ...over,
  };
}

describe("generalPostName", () => {
  it("uses the internal name when there is one", () => {
    expect(generalPostName({ title: "  Spring offers ", post: "Hello" })).toBe("Spring offers");
  });
  it("falls back to the first line of the text", () => {
    expect(generalPostName({ title: "", post: "<br>First line<br>Second line" })).toBe("First line");
    expect(generalPostName({ title: "  ", post: "Line one\nLine two" })).toBe("Line one");
  });
  it("falls back to General post when both are empty", () => {
    expect(generalPostName({ title: "", post: "" })).toBe("General post");
    expect(generalPostName({ title: null, post: "<br><br>" })).toBe("General post");
  });
});

describe("generalPostCover", () => {
  it("is the first ticked photo, skipping unticked ones", () => {
    expect(generalPostCover({ post_images: [{ url: "a", selected: false }, { url: "b", selected: true }, { url: "c", selected: true }] })).toBe("b");
  });
  it("is null when nothing is ticked or there are no photos", () => {
    expect(generalPostCover({ post_images: [{ url: "a", selected: false }] })).toBeNull();
    expect(generalPostCover({ post_images: null })).toBeNull();
  });
});

describe("generalPostStatus and delete rule", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  it("derives draft, scheduled and posted like quote posts", () => {
    expect(generalPostStatus(item(), now)).toBe("draft");
    expect(generalPostStatus(item({ onlySocialsId: "x", postSchedule: "2026-12-05T09:00:00Z" }), now)).toBe("scheduled");
    expect(generalPostStatus(item({ onlySocialsId: "x", postSchedule: "2026-12-01T09:00:00Z" }), now)).toBe("posted");
  });
  it("only a post that is not on OnlySocials can be deleted", () => {
    expect(canDeleteGeneralPost(item())).toBe(true);
    expect(canDeleteGeneralPost(item({ onlySocialsId: "x" }))).toBe(false);
  });
});

describe("mergeStatusCounts", () => {
  const quotes = { total: 10, not_generated: 4, draft: 3, scheduled: 2, posted: 1 };
  it("adds the general counts and leaves not generated alone", () => {
    expect(mergeStatusCounts(quotes, { total: 5, draft: 2, scheduled: 2, posted: 1 })).toEqual({
      total: 15, not_generated: 4, draft: 5, scheduled: 4, posted: 2,
    });
  });
  it("returns the quote counts while general counts are missing, and undefined while quotes load", () => {
    expect(mergeStatusCounts(quotes, undefined)).toBe(quotes);
    expect(mergeStatusCounts(undefined, { total: 1, draft: 1, scheduled: 0, posted: 0 })).toBeUndefined();
  });
});

describe("buildBoardItems", () => {
  const quote = (id: string) => ({ id }) as EnrichedQuote;
  it("puts general posts first, in the given order, then the quotes", () => {
    const out = buildBoardItems([item({ id: "g2" }), item({ id: "g1" })], [quote("q1"), quote("q2")]);
    expect(out.map((i) => i.key)).toEqual(["general-g2", "general-g1", "quote-q1", "quote-q2"]);
  });
  it("shows a repeated general id once", () => {
    expect(buildBoardItems([item({ id: "g1" }), item({ id: "g1" })], []).length).toBe(1);
  });
});

describe("payload and deal builders", () => {
  it("create payload carries only what has a value", () => {
    expect(buildCreateGeneralPayload({ name: "  ", post: "" })).toEqual({});
    expect(buildCreateGeneralPayload({ name: " Offer ", post: "Hi" })).toEqual({ title: "Offer", post: "Hi" });
  });
  it("a new general deal has no id and no quote", () => {
    const deal = newGeneralDeal();
    expect(deal.id).toBe("");
    expect(isGeneralDeal(deal)).toBe(true);
    expect(isNewGeneralDeal(deal)).toBe(true);
  });
  it("an existing general card becomes a quote-less deal with its fields", () => {
    const deal = generalItemToDeal(item({ id: "g9", title: "T", post: "P", post_images: [{ url: "u", selected: true }], postSchedule: "2026-12-05T09:00:00Z", onlySocialsId: "x" }));
    expect(deal).toMatchObject({ id: "g9", title: "T", post: "P", quote_id: null, onlySocialsId: "x", post_images: [{ url: "u", selected: true }] });
    expect(isNewGeneralDeal(deal)).toBe(false);
  });
  it("a quote deal is not general", () => {
    expect(isGeneralDeal({ quote_id: "q1" })).toBe(false);
    expect(isGeneralDeal(null)).toBe(false);
  });
});

describe("generalEmptyReason", () => {
  it("blocks scheduling a post with no text and no photo", () => {
    expect(generalEmptyReason({ plainTextLength: 0, imageCount: 0 })).toBe("Add some text or a photo before scheduling this post");
  });
  it("allows text only or a photo only", () => {
    expect(generalEmptyReason({ plainTextLength: 5, imageCount: 0 })).toBeNull();
    expect(generalEmptyReason({ plainTextLength: 0, imageCount: 1 })).toBeNull();
  });
});

describe("calendarCountsLine with merged counts", () => {
  const quotes = { total: 6, not_generated: 1, draft: 1, scheduled: 2, posted: 2 };
  it("counts quote and general posts together", () => {
    const merged = mergeStatusCounts(quotes, { total: 3, draft: 2, scheduled: 1, posted: 0 });
    expect(calendarCountsLine(merged)).toBe("Calendar view · 3 scheduled · 3 drafts");
  });
  it("uses the singular draft and is empty while loading", () => {
    expect(calendarCountsLine({ scheduled: 0, draft: 1 })).toBe("Calendar view · 0 scheduled · 1 draft");
    expect(calendarCountsLine(undefined)).toBe("");
  });
  it("a new general deal has no nights", () => {
    expect(newGeneralDeal().nights).toBeNull();
  });
});
