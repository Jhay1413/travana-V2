import { describe, expect, it } from "vitest";
import { buildSaveTextPayload, shouldPreSaveText } from "./save-payload";
import { scheduleToLocal } from "@/features/social/lib/schedule-time";

// Built from local parts so the expectation holds in any timezone the test runs in.
const stored = new Date(2026, 11, 1, 9, 30).toISOString();

describe("scheduleToLocal", () => {
  it("renders the stored instant as the browser's wall clock", () => {
    expect(scheduleToLocal(stored)).toBe("2026-12-01T09:30");
  });
  it("is empty for a missing or invalid schedule", () => {
    expect(scheduleToLocal(null)).toBe("");
    expect(scheduleToLocal(undefined)).toBe("");
    expect(scheduleToLocal("nonsense")).toBe("");
  });
});

describe("buildSaveTextPayload", () => {
  it("a pending post carries the wall clock of its stored schedule", () => {
    expect(buildSaveTextPayload({ post: "hi", postSchedule: stored, isPending: true, isScheduled: true, accountIds: [1] })).toEqual({
      post: "hi",
      postScheduleLocal: "2026-12-01T09:30",
    });
  });

  it("a draft sends the text and the ticked accounts, never a schedule", () => {
    expect(buildSaveTextPayload({ post: "hi", postSchedule: null, isPending: false, isScheduled: false, accountIds: [1, 2] })).toEqual({
      post: "hi",
      accountIds: [1, 2],
    });
  });

  it("a draft with no ticked accounts sends only the text", () => {
    expect(buildSaveTextPayload({ post: "hi", postSchedule: null, isPending: false, isScheduled: false, accountIds: [] })).toEqual({ post: "hi" });
  });

  it("an already posted post sends only the text", () => {
    expect(buildSaveTextPayload({ post: "hi", postSchedule: stored, isPending: false, isScheduled: true, accountIds: [1] })).toEqual({ post: "hi" });
  });

  it("omits postScheduleLocal when the stored schedule cannot be read", () => {
    expect(buildSaveTextPayload({ post: "hi", postSchedule: "nonsense", isPending: true, isScheduled: true })).toEqual({ post: "hi" });
  });
});

describe("shouldPreSaveText", () => {
  it("skips the pre-save for a pending post only", () => {
    expect(shouldPreSaveText(true)).toBe(false);
    expect(shouldPreSaveText(false)).toBe(true);
  });
});

describe("buildSaveTextPayload photo list", () => {
  const postImages = [
    { url: "/b", selected: true },
    { url: "/a", selected: false },
  ];

  it("a draft sends the ordered photo list with the text", () => {
    expect(buildSaveTextPayload({ post: "hi", postSchedule: null, isPending: false, isScheduled: false, postImages })).toEqual({
      post: "hi",
      postImages,
    });
  });

  it("an empty list is sent (everything removed); null means nothing to save and is left out", () => {
    expect(buildSaveTextPayload({ post: "hi", postSchedule: null, isPending: false, isScheduled: false, postImages: [] }).postImages).toEqual([]);
    expect(buildSaveTextPayload({ post: "hi", postSchedule: null, isPending: false, isScheduled: false, postImages: null })).toEqual({ post: "hi" });
  });

  it("a scheduled or already-posted post never sends the list", () => {
    expect(buildSaveTextPayload({ post: "hi", postSchedule: stored, isPending: true, isScheduled: true, postImages })).not.toHaveProperty("postImages");
    expect(buildSaveTextPayload({ post: "hi", postSchedule: stored, isPending: false, isScheduled: true, postImages })).not.toHaveProperty("postImages");
  });

  it("carries the cover the editor loaded with next to the list, including null for 'no cover'", () => {
    const base = { post: "hi", postSchedule: null, isPending: false, isScheduled: false, postImages };
    expect(buildSaveTextPayload({ ...base, baselineCover: "/a" })).toMatchObject({ postImages, postImagesBaselineCover: "/a" });
    expect(buildSaveTextPayload({ ...base, baselineCover: null })).toHaveProperty("postImagesBaselineCover", null);
  });

  it("sends no baseline before the gallery is seeded, and none without a list or for a scheduled post", () => {
    const base = { post: "hi", postSchedule: stored, isPending: false, isScheduled: false };
    expect(buildSaveTextPayload({ ...base, postImages })).not.toHaveProperty("postImagesBaselineCover");
    expect(buildSaveTextPayload({ ...base, postImages: null, baselineCover: "/a" })).not.toHaveProperty("postImagesBaselineCover");
    expect(buildSaveTextPayload({ ...base, isScheduled: true, postImages, baselineCover: "/a" })).not.toHaveProperty("postImagesBaselineCover");
  });
});
