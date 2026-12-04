import type { PostImage } from "@shared/schema";
import type { ImageItem, UrlImage } from "./editor.types";

/** How many gallery photos a brand-new post starts with ticked. A default only: users can add any others. */
export const DEFAULT_SELECTED_IMAGES = 5;

/**
 * Gallery photos (quote order, cover first) with their in-the-post flag, ready to become the editor's list.
 *
 * - Nothing saved yet: the first `DEFAULT_SELECTED_IMAGES` are selected, the rest are left out.
 * - A saved list: its order and ticks win. Photos added to the gallery since come last, unticked; saved urls that
 *   are no longer in the gallery are dropped (the editor has no way to add a standalone link, so nothing else owns them).
 */
export function seedPostImages(galleryUrls: readonly string[], saved: readonly PostImage[] | null | undefined): PostImage[] {
  const gallery = Array.from(new Set(galleryUrls));
  if (!saved) return gallery.map((url, i) => ({ url, selected: i < DEFAULT_SELECTED_IMAGES }));

  const inGallery = new Set(gallery);
  const kept = saved.filter((entry, i) => inGallery.has(entry.url) && saved.findIndex((e) => e.url === entry.url) === i);
  const known = new Set(kept.map((entry) => entry.url));
  return [
    ...kept.map((entry) => ({ url: entry.url, selected: entry.selected })),
    ...gallery.filter((url) => !known.has(url)).map((url) => ({ url, selected: false })),
  ];
}

/** The post's cover: the url of the first ticked photo, null when none is ticked. */
export function firstSelectedUrl(list: readonly PostImage[]): string | null {
  return list.find((entry) => entry.selected)?.url ?? null;
}

/**
 * The list to save with a draft: ticked photos in the order the post will use, then the unticked ones as listed.
 * Null while the gallery is not loaded (or empty), so a failed load can never wipe what was saved.
 */
export function buildPostImageList(imageOrder: readonly ImageItem[], urlImages: readonly UrlImage[]): PostImage[] | null {
  if (urlImages.length === 0) return null;
  const ticked = imageOrder.flatMap((item) => (item.type === "url" ? [{ url: item.data.url, selected: true }] : []));
  const tickedUrls = new Set(ticked.map((entry) => entry.url));
  return [...ticked, ...urlImages.filter((img) => !tickedUrls.has(img.url)).map((img) => ({ url: img.url, selected: false }))];
}
