import { z } from "zod";
import { IMAGE_ORDER_TOKEN } from "./media-order";
import { ALLOWED_IMAGE_MIME_TYPES } from "../../utils/image-storage";
import { GENERAL_POST_MAX_IMAGE_BYTES, GENERAL_POST_MAX_UPLOAD_FILES, GENERAL_POST_STATUSES } from "./social-post.types";
import type { GeneralPostFilters } from "./social-post.types";

/** `imageOrder` arrives as a JSON string inside the multipart body. */
export const imageOrderField = z
  .string()
  .optional()
  .refine(
    (raw) => {
      if (raw === undefined || raw.trim() === "") return true;
      try {
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) && parsed.every((t) => typeof t === "string" && IMAGE_ORDER_TOKEN.test(t));
      } catch {
        return false;
      }
    },
    { message: "imageOrder must be a JSON array of existing:<id>, url:<n> or file:<n> entries" },
  );

/** Parses the multipart `accountIds` JSON string; undefined when absent. Assumes the validator already passed. */
export function parseAccountIdsField(raw: unknown): number[] | undefined {
  if (typeof raw !== "string" || raw.trim() === "") return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === "number") : undefined;
  } catch {
    return undefined;
  }
}

/** `accountIds` arrives as a JSON string inside the multipart body: at least one positive integer id. */
export const accountIdsField = z
  .string()
  .optional()
  .refine(
    (raw) => {
      if (raw === undefined || raw.trim() === "") return true;
      try {
        const parsed: unknown = JSON.parse(raw);
        return (
          Array.isArray(parsed) &&
          parsed.length >= 1 &&
          parsed.length <= 20 &&
          parsed.every((n) => typeof n === "number" && Number.isInteger(n) && n > 0)
        );
      } catch {
        return false;
      }
    },
    { message: "Choose at least one account to post to" },
  );

// Only `imageOrder` and `accountIds` is checked here; the controller still reads the other multipart fields itself.
const scheduleBody = z.object({ imageOrder: imageOrderField, accountIds: accountIdsField }).passthrough();

export const scheduleMediaSchema = z.object({ body: scheduleBody });

/** Photos remembered on a draft: ordered, unique urls (max 60) with their in-the-post flag. */
export const postImagesField = z
  .array(z.object({ url: z.string().min(1).max(4000), selected: z.boolean() }).strict())
  .max(60)
  .refine((list) => new Set(list.map((i) => i.url)).size === list.length, { message: "Duplicate image urls" });

/**
 * PATCH /social-posts/:id: only the post text, the chosen accounts and the draft's photo list may change; unknown keys are refused.
 * `postScheduleLocal` is never stored; it only tells OnlySocials which time to keep when the text of a pending post is pushed.
 */
export const updateSocialPostSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
  body: z
    .object({
      /** Internal card name; general posts only (refused with 400 on a quote-backed post). */
      title: z.string().max(200).optional(),
      post: z.string().max(20000).optional(),
      postImages: postImagesField.optional(),
      /** The cover (first ticked photo) the editor loaded with; null when it had none. Only a different new cover swaps the quote's. */
      postImagesBaselineCover: z.string().min(1).max(4000).nullable().optional(),
      accountIds: z.array(z.number().int().positive()).min(1).max(20).optional(),
      postScheduleLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/).optional(),
    })
    .strict(),
});

/** POST /social-posts: a blank general post. Both fields optional; an empty title is stored as "". */
export const createGeneralPostSchema = z.object({
  body: z
    .object({
      title: z.string().max(200).optional(),
      post: z.string().max(20000).optional(),
    })
    .strict(),
});

/** DELETE /social-posts/:id (general posts only; the service refuses quote-backed ones). */
export const deleteGeneralPostSchema = z.object({ params: z.object({ id: z.string().uuid() }) });

/** GET /social-posts/general/:id */
export const generalPostIdSchema = z.object({ params: z.object({ id: z.string().uuid() }) });

const isoDateTime = z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), { message: "Must be an ISO date-time" });

const generalListQuery = z.object({
  page: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  status: z.enum(GENERAL_POST_STATUSES).optional(),
  search: z.string().max(200).optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
});

const generalCountsQuery = generalListQuery.pick({ search: true, from: true, to: true });

/** GET /social-posts/general */
export const listGeneralPostsSchema = z.object({ query: generalListQuery.passthrough() });

/** GET /social-posts/general/status-counts */
export const generalPostStatusCountsSchema = z.object({ query: generalCountsQuery.passthrough() });

/** Re-parses an already validated query into typed filters (the validate() middleware does not replace req.query). */
export function parseGeneralListQuery(query: unknown): GeneralPostFilters {
  return generalListQuery.parse(query);
}

export function parseGeneralCountsQuery(query: unknown): Pick<GeneralPostFilters, "search" | "from" | "to"> {
  return generalCountsQuery.parse(query);
}

/** POST /social-posts/general/uploads/presign: images only, declared size capped. */
export const presignGeneralPostImagesSchema = z.object({
  body: z.object({
    files: z
      .array(
        z.object({
          filename: z.string().min(1, "filename is required").max(255),
          contentType: z.enum(ALLOWED_IMAGE_MIME_TYPES, {
            errorMap: () => ({ message: `contentType must be one of: ${ALLOWED_IMAGE_MIME_TYPES.join(", ")}` }),
          }),
          size: z.number().int().positive().max(GENERAL_POST_MAX_IMAGE_BYTES, "Each image must be 20 MB or smaller"),
        }),
      )
      .min(1, "At least one file is required")
      .max(GENERAL_POST_MAX_UPLOAD_FILES, `At most ${GENERAL_POST_MAX_UPLOAD_FILES} files may be presigned at once`),
  }),
});
