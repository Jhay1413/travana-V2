import { describe, expect, it } from "vitest";
import { buildSaveTextPayload } from "./save-payload";
import { buildOrderedUpload } from "./image-order";
import { isDirtySnapshot } from "./dirty-check";
import type { ImageItem } from "./editor.types";

describe("general post save payload", () => {
  it("sends the internal name, text, photos and accounts, and no cover baseline", () => {
    const data = buildSaveTextPayload({
      title: "Offer", post: "Hi", postSchedule: null, isPending: false, isScheduled: false,
      accountIds: [3], postImages: [{ url: "/p1", selected: true }, { url: "/p2", selected: false }],
    });
    expect(data).toEqual({ title: "Offer", post: "Hi", accountIds: [3], postImages: [{ url: "/p1", selected: true }, { url: "/p2", selected: false }] });
    expect("postImagesBaselineCover" in data).toBe(false);
  });
  it("omits the title for a quote post", () => {
    expect("title" in buildSaveTextPayload({ post: "Hi", postSchedule: null, isPending: false, isScheduled: false })).toBe(false);
  });
});

describe("scheduling a general post sends the stored photos as image urls", () => {
  const url = (u: string): ImageItem => ({ type: "url", sortKey: `url-${u}`, data: { url: u, name: "n", source: "upload", selected: true } });
  it("keeps proxy urls in order with matching tokens", () => {
    const upload = buildOrderedUpload([url("/api/v2/files/img?key=b"), url("/api/v2/files/img?key=a")]);
    expect(upload.urls).toEqual(["/api/v2/files/img?key=b", "/api/v2/files/img?key=a"]);
    expect(upload.tokens).toEqual(["url:0", "url:1"]);
    expect(upload.files).toEqual([]);
  });
});

describe("dirty check with the internal name", () => {
  const base = { post: "x", name: "A", schedule: "", images: null, accounts: null };
  it("is dirty when only the name changed", () => {
    expect(isDirtySnapshot(base, { ...base, name: "B" })).toBe(true);
  });
  it("is clean when nothing changed, and a quote post (no name) stays clean", () => {
    expect(isDirtySnapshot(base, { ...base })).toBe(false);
    expect(isDirtySnapshot({ post: "x", schedule: "", images: null }, { post: "x", schedule: "", images: null })).toBe(false);
  });
});
