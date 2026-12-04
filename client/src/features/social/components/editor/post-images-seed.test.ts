import { describe, expect, it } from "vitest";
import { buildPostImageList, DEFAULT_SELECTED_IMAGES, firstSelectedUrl, seedPostImages } from "./post-images-seed";
import type { ImageItem, UrlImage } from "./editor.types";

const urls = (n: number) => Array.from({ length: n }, (_, i) => `https://q/${i}.jpg`);
const ticked = (list: { selected: boolean }[]) => list.filter((e) => e.selected).length;

describe("seedPostImages with nothing saved", () => {
  it("selects the first 5 in gallery order and leaves the rest out", () => {
    const list = seedPostImages(urls(8), null);
    expect(DEFAULT_SELECTED_IMAGES).toBe(5);
    expect(list.map((e) => e.url)).toEqual(urls(8));
    expect(list.map((e) => e.selected)).toEqual([true, true, true, true, true, false, false, false]);
  });

  it("selects everything when the gallery has 5 or fewer", () => {
    expect(ticked(seedPostImages(urls(3), undefined))).toBe(3);
    expect(ticked(seedPostImages(urls(5), null))).toBe(5);
  });

  it("is empty for an empty gallery and ignores repeated urls", () => {
    expect(seedPostImages([], null)).toEqual([]);
    expect(seedPostImages(["a", "a", "b"], null)).toEqual([
      { url: "a", selected: true },
      { url: "b", selected: true },
    ]);
  });
});

describe("seedPostImages with a saved list", () => {
  it("keeps the saved order and ticks, even beyond 5 selected", () => {
    const g = urls(8);
    const saved = [g[7], g[2], g[0], g[1], g[3], g[4], g[5], g[6]].map((url, i) => ({ url, selected: i !== 1 }));
    expect(seedPostImages(g, saved)).toEqual(saved);
    expect(ticked(seedPostImages(g, saved))).toBe(7);
  });

  it("appends photos added to the gallery since, unticked, in gallery order", () => {
    const g = urls(4);
    const saved = [
      { url: g[1], selected: true },
      { url: g[0], selected: false },
    ];
    expect(seedPostImages(g, saved)).toEqual([
      { url: g[1], selected: true },
      { url: g[0], selected: false },
      { url: g[2], selected: false },
      { url: g[3], selected: false },
    ]);
  });

  it("drops saved urls that are no longer in the gallery", () => {
    const g = urls(2);
    const saved = [
      { url: "https://gone/x.jpg", selected: true },
      { url: g[1], selected: true },
    ];
    expect(seedPostImages(g, saved)).toEqual([
      { url: g[1], selected: true },
      { url: g[0], selected: false },
    ]);
  });

  it("an empty saved list means 'everything removed', not 'nothing saved'", () => {
    expect(ticked(seedPostImages(urls(3), []))).toBe(0);
  });

  it("collapses a repeated saved url to its first entry", () => {
    const g = urls(1);
    expect(seedPostImages(g, [{ url: g[0], selected: true }, { url: g[0], selected: false }])).toEqual([{ url: g[0], selected: true }]);
  });
});

describe("buildPostImageList", () => {
  const img = (url: string, selected: boolean): UrlImage => ({ url, name: "n", source: "quote", selected });
  const item = (url: string): ImageItem => ({ type: "url", sortKey: `url-${url}`, data: img(url, true) });

  it("lists ticked photos in post order, then the unticked ones", () => {
    const gallery = [img("a", false), img("b", true), img("c", true), img("d", false)];
    expect(buildPostImageList([item("c"), item("b")], gallery)).toEqual([
      { url: "c", selected: true },
      { url: "b", selected: true },
      { url: "a", selected: false },
      { url: "d", selected: false },
    ]);
  });

  it("ignores uploads and existing media; they are not part of the saved list", () => {
    const local: ImageItem = {
      type: "local",
      sortKey: "loc-1",
      data: { localId: "1", file: new File(["x"], "x.png", { type: "image/png" }), previewUrl: "blob:x" },
    };
    expect(buildPostImageList([local, item("a")], [img("a", true)])).toEqual([{ url: "a", selected: true }]);
  });

  it("is null while the gallery has not loaded, so a saved list is never wiped", () => {
    expect(buildPostImageList([], [])).toBeNull();
  });

  it("round-trips through seedPostImages", () => {
    const gallery = [img("a", false), img("b", true), img("c", true)];
    const saved = buildPostImageList([item("c"), item("b")], gallery);
    expect(seedPostImages(["a", "b", "c"], saved)).toEqual(saved);
  });
});

describe("firstSelectedUrl (the post's cover)", () => {
  it("is the first ticked photo, skipping unticked ones", () => {
    expect(firstSelectedUrl([{ url: "a", selected: false }, { url: "b", selected: true }, { url: "c", selected: true }])).toBe("b");
  });

  it("is null when nothing is ticked or the list is empty", () => {
    expect(firstSelectedUrl([{ url: "a", selected: false }])).toBeNull();
    expect(firstSelectedUrl([])).toBeNull();
  });
});
