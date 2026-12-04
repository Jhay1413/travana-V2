import { db } from "../../config/database";
import { quoteImages, deal_images, accommodation_images, lodge_images } from "@shared/schema";
import { eq, and, asc, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { planCoverMove } from "./quote-image-cover";

export const quoteImageRepository = {
  /**
   * Add multiple images to a quote.
   *
   * The hasPrimary check + insert is wrapped in a single db.transaction so the
   * read and write are atomic — without this, two concurrent addImages calls
   * for the same quote could both read hasPrimary=false and each insert their
   * own primary image, leaving two rows marked primary.
   */
  async addImages(quoteId: string, imageUrls: string[]) {
    return db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: quoteImages.id })
        .from(quoteImages)
        .where(and(eq(quoteImages.quoteId, quoteId), eq(quoteImages.isPrimary, true)));

      const hasPrimary = existing.length > 0;

      // New images append to the end of the existing order. Read inside the
      // same transaction as the insert so two concurrent adds can't both claim
      // the same starting position.
      const [{ maxPosition } = { maxPosition: null }] = await tx
        .select({ maxPosition: sql<number | null>`MAX(${quoteImages.position})` })
        .from(quoteImages)
        .where(eq(quoteImages.quoteId, quoteId));
      const nextPosition = (maxPosition ?? -1) + 1;

      const imagesToInsert = imageUrls.map((url, index) => ({
        id: randomUUID(),
        quoteId,
        url,
        isPrimary: !hasPrimary && index === 0,
        position: nextPosition + index,
      }));

      const insertedImages = await tx
        .insert(quoteImages)
        .values(imagesToInsert)
        .returning();

      return insertedImages;
    });
  },

  /**
   * Get the stored URL for a single image THIS quote owns (quote_images, or deal_images owned by the
   * quote), used to clean up S3 on delete. Shared accommodation / lodge library images are not the
   * quote's to delete and are never returned here (see isSharedGalleryImage).
   */
  async getImageUrl(quoteId: string, imageId: string): Promise<string | null> {
    const [quoteImageRow] = await db
      .select({ url: quoteImages.url })
      .from(quoteImages)
      .where(and(eq(quoteImages.id, imageId), eq(quoteImages.quoteId, quoteId)))
      .limit(1);
    if (quoteImageRow?.url) return quoteImageRow.url;

    const [dealImageRow] = await db
      .select({ url: deal_images.image_url })
      .from(deal_images)
      .where(and(eq(deal_images.id, imageId), eq(deal_images.owner_id, quoteId)))
      .limit(1);
    return dealImageRow?.url ?? null;
  },

  /**
   * True when imageId is a row of the shared accommodation or lodge image library. Those are master
   * records shared by every quote for that hotel or lodge, so a quote or booking endpoint must never
   * delete them. (There is no per-quote "hidden" marker, so such a removal is refused instead.)
   */
  async isSharedGalleryImage(imageId: string): Promise<boolean> {
    const [accommodationRow] = await db
      .select({ id: accommodation_images.id })
      .from(accommodation_images)
      .where(eq(accommodation_images.id, imageId))
      .limit(1);
    if (accommodationRow) return true;
    const [lodgeRow] = await db.select({ id: lodge_images.id }).from(lodge_images).where(eq(lodge_images.id, imageId)).limit(1);
    return !!lodgeRow;
  },

  /**
   * Get all images for a quote
   */
  async getByQuoteId(quoteId: string) {
    const images = await db
      .select()
      .from(quoteImages)
      .where(eq(quoteImages.quoteId, quoteId))
      // `id` is a random UUID, so it's only a stable tiebreak, not an order —
      // `position` is what actually carries the arrangement.
      .orderBy(asc(quoteImages.position), asc(quoteImages.id));

    return images;
  },

  /**
   * Apply a user-chosen order. `imageIds` is the full desired sequence; each row
   * takes its index as its new position. Ids that don't belong to this quote are
   * ignored — the merged gallery can hand back ids from the shared
   * accommodation/lodge libraries, which have no per-quote row to reorder.
   *
   * Runs as one transaction so a partial write can't leave the gallery in a
   * half-reordered state.
   */
  async reorder(quoteId: string, imageIds: string[]): Promise<void> {
    if (imageIds.length === 0) return;
    await db.transaction(async (tx) => {
      for (const [index, imageId] of imageIds.entries()) {
        await tx
          .update(quoteImages)
          .set({ position: index })
          .where(and(eq(quoteImages.id, imageId), eq(quoteImages.quoteId, quoteId)));
      }
    });
  },

  /**
   * Reorder by URL rather than id. The quote edit form knows the arrangement it
   * wants before the new images exist as rows, so it has URLs but no ids —
   * matching on URL lets one call set positions for both freshly-inserted and
   * already-saved images. URLs not belonging to this quote simply match nothing.
   *
   * The first URL also becomes the primary image. This path is only ever used by
   * the quote form, whose picker states "the first image is used as the main
   * photo" and expresses "set as main" as a move to the front — without this the
   * flag would keep pointing at whatever was primary when the quote was created,
   * and readers that sort on isPrimary (the social-post cards) would keep showing
   * the old image. The Arrange dialog reorders by id instead and has its own
   * explicit primary control, so its ordering deliberately leaves the flag alone.
   */
  async reorderByUrl(quoteId: string, imageUrls: string[]): Promise<void> {
    if (imageUrls.length === 0) return;
    await db.transaction(async (tx) => {
      for (const [index, url] of imageUrls.entries()) {
        await tx
          .update(quoteImages)
          .set({ position: index })
          .where(and(eq(quoteImages.quoteId, quoteId), eq(quoteImages.url, url)));
      }

      // Resolve the new primary to a single row id first: the same URL can appear
      // on more than one row, and a URL from the shared accommodation/lodge
      // libraries has no row here at all — in which case the existing primary is
      // left untouched rather than cleared, which would leave the quote with none.
      const [newPrimary] = await tx
        .select({ id: quoteImages.id })
        .from(quoteImages)
        .where(and(eq(quoteImages.quoteId, quoteId), eq(quoteImages.url, imageUrls[0])))
        .orderBy(asc(quoteImages.id))
        .limit(1);

      if (!newPrimary) return;

      await tx
        .update(quoteImages)
        .set({ isPrimary: false })
        .where(and(eq(quoteImages.quoteId, quoteId), eq(quoteImages.isPrimary, true)));

      await tx
        .update(quoteImages)
        .set({ isPrimary: true })
        .where(eq(quoteImages.id, newPrimary.id));
    });
  },

  /**
   * Make the quote_images row with this URL the cover: it takes position 0 and the isPrimary flag, every
   * other image keeps its relative order (shifted down by one where needed) and loses the flag. The same URL
   * on more than one row resolves to the first of them. Returns false, writing nothing, when the quote has no
   * row with that URL. One transaction, so the gallery is never left with two covers or none.
   */
  async setCoverByUrl(quoteId: string, url: string): Promise<boolean> {
    return db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: quoteImages.id, url: quoteImages.url, position: quoteImages.position, isPrimary: quoteImages.isPrimary })
        .from(quoteImages)
        .where(eq(quoteImages.quoteId, quoteId))
        .orderBy(asc(quoteImages.position), asc(quoteImages.id));
      const updates = planCoverMove(rows, url);
      if (!updates) return false;
      const targetId = rows.find((row) => row.url === url)?.id;
      // Blanket clear first (not only the rows read above): a primary added by a concurrent write between the
      // read and here would otherwise survive next to the new cover.
      if (targetId) {
        await tx
          .update(quoteImages)
          .set({ isPrimary: false })
          .where(and(eq(quoteImages.quoteId, quoteId), sql`${quoteImages.id} <> ${targetId}`));
      }
      for (const { id, position, isPrimary } of updates) {
        await tx.update(quoteImages).set({ position, isPrimary }).where(eq(quoteImages.id, id));
      }
      return true;
    });
  },

  /**
   * Delete a specific image THIS quote owns. A quote's images array is a merge of quoteImages,
   * deal_images, accommodation_images and lodge_images, each labelled with the row's own id, but only the
   * first two belong to the quote. The accommodation_images / lodge_images rows are shared master records
   * and are NEVER deleted from here.
   */
  async deleteImage(quoteId: string, imageId: string) {
    await Promise.all([
      db.delete(quoteImages).where(and(eq(quoteImages.id, imageId), eq(quoteImages.quoteId, quoteId))),
      db.delete(deal_images).where(and(eq(deal_images.id, imageId), eq(deal_images.owner_id, quoteId))),
    ]);
  },

  /**
   * Check whether any row across quote_images, accommodation_images,
   * lodge_images or deal_images still references this exact URL string.
   * Used to guard S3 deletion — accommodation_images / lodge_images are
   * master inventory tables shared across every quote for that hotel/lodge,
   * so an S3 object must not be removed while any of them still points at it.
   */
  async isUrlReferenced(url: string): Promise<boolean> {
    const [quoteImageRow] = await db
      .select({ id: quoteImages.id })
      .from(quoteImages)
      .where(eq(quoteImages.url, url))
      .limit(1);
    if (quoteImageRow) return true;

    const [accommodationRow] = await db
      .select({ id: accommodation_images.id })
      .from(accommodation_images)
      .where(eq(accommodation_images.image_url, url))
      .limit(1);
    if (accommodationRow) return true;

    const [lodgeRow] = await db
      .select({ id: lodge_images.id })
      .from(lodge_images)
      .where(eq(lodge_images.image_url, url))
      .limit(1);
    if (lodgeRow) return true;

    const [dealImageRow] = await db
      .select({ id: deal_images.id })
      .from(deal_images)
      .where(eq(deal_images.image_url, url))
      .limit(1);
    return !!dealImageRow;
  },

  /**
   * Set an image as primary (and unset others)
   */
  async setPrimaryImage(quoteId: string, imageId: string) {
    const [target] = await db
      .select({ id: quoteImages.id })
      .from(quoteImages)
      .where(and(eq(quoteImages.id, imageId), eq(quoteImages.quoteId, quoteId)))
      .limit(1);

    if (!target) return undefined;

    await db
      .update(quoteImages)
      .set({ isPrimary: false })
      .where(eq(quoteImages.quoteId, quoteId));

    const [updatedImage] = await db
      .update(quoteImages)
      .set({ isPrimary: true })
      .where(
        and(
          eq(quoteImages.id, imageId),
          eq(quoteImages.quoteId, quoteId)
        )
      )
      .returning();

    return updatedImage;
  },

  /**
   * Swap one image URL for another on a quote, keeping position / isPrimary.
   * Updates quote_images first; only when no quote_images row matched does it
   * fall back to the legacy deal_images rows (owner_id = quote id). Returns the
   * number of rows changed.
   */
  async replaceImageUrl(quoteId: string, fromUrl: string, toUrl: string): Promise<number> {
    const updated = await db
      .update(quoteImages)
      .set({ url: toUrl })
      .where(and(eq(quoteImages.quoteId, quoteId), eq(quoteImages.url, fromUrl)))
      .returning({ id: quoteImages.id });
    if (updated.length > 0) return updated.length;

    const legacy = await db
      .update(deal_images)
      .set({ image_url: toUrl })
      .where(and(eq(deal_images.owner_id, quoteId), eq(deal_images.image_url, fromUrl)))
      .returning({ id: deal_images.id });
    return legacy.length;
  },
};
