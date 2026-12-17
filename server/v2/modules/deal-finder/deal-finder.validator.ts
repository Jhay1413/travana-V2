import { z } from "zod";
import { ALLOWED_IMAGE_MIME_TYPES, isStoredProxyUrl } from "../../utils/image-storage";
import { COMMUNITY_CAPTION_MAX, COMMUNITY_HOOK_MAX, COMMUNITY_WHO_FOR } from "@shared/community/community-feed.contract";
import { stripHtml } from "../community-post-ingest/community-post-ingest.validator";
import { communityFeedQueryShape, toFeedFilters } from "../community-post/community-post.validator";
import {
  DEAL_FINDER_DEFAULT_PAGE_SIZE,
  DEAL_FINDER_MAX_PAGE_SIZE,
  DEAL_FINDER_OWNERS,
  type DealFinderFeedFilters,
  type DealFinderPostInput,
} from "./deal-finder.types";

/** Same plain-text rules as the ingest API (HTML stripped, whitespace collapsed), applied to the saved deal. */
const text = (max: number) => z.string().max(max * 4).transform(stripHtml).refine((v) => v.length <= max, `Must be at most ${max} characters`);
const optionalText = (max: number) =>
  text(max)
    .nullish()
    .transform((v) => (v ? v : null));

const httpsUrl = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((v) => {
      try {
        return new URL(v).protocol === "https:";
      } catch {
        return false;
      }
    }, "Must be an https URL");

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "travelDate must be YYYY-MM-DD")
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "travelDate is not a real date");

/** Our own image proxy URL, or a plain http(s) URL. Anything else (data:, javascript:, a relative path) is refused. */
function isProxyOrHttpUrl(value: string): boolean {
  if (isStoredProxyUrl(value)) return true;
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

export const FORM_VALUES_MAX_BYTES = 64 * 1024;
/** A photo a Deal finder uploads straight to S3 may be at most this big (signed into the upload URL). */
export const DEAL_FINDER_MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const formValuesSchema = z.record(z.unknown()).refine((v) => {
  try {
    return Buffer.byteLength(JSON.stringify(v), "utf8") <= FORM_VALUES_MAX_BYTES;
  } catch {
    return false;
  }
}, "formValues is too large (64 KB at most)");

const dealSchema = z
  .object({
    title: text(200).refine((v) => v.length > 0, "title is required"),
    subtitle: optionalText(300),
    destination: optionalText(150),
    country: optionalText(100),
    hotelName: optionalText(200),
    tourOperator: optionalText(100),
    departureAirport: optionalText(100),
    boardBasis: optionalText(60),
    nights: z.number().int().min(1).max(365).nullish().transform((v) => v ?? null),
    travelDate: isoDate.nullish().transform((v) => v ?? null),
    price: z.number().min(0).max(99_999_999).nullish().transform((v) => (v === null || v === undefined ? null : v.toFixed(2))),
    priceBasis: z.enum(["pp", "total"]).nullish().transform((v) => v ?? null),
    currency: z
      .string()
      .regex(/^[A-Za-z]{3}$/, "currency must be a 3-letter code")
      .transform((v) => v.toUpperCase())
      .optional()
      .transform((v) => v ?? "GBP"),
    dealUrl: httpsUrl(2000).nullish().transform((v) => v ?? null),
    hashtags: z
      .array(text(60))
      .max(30)
      .optional()
      .transform((list) => Array.from(new Set((list ?? []).map((t) => t.replace(/^#+/, "")).filter(Boolean)))),
    hook: optionalText(COMMUNITY_HOOK_MAX),
    caption: optionalText(COMMUNITY_CAPTION_MAX),
    whoFor: z.enum(COMMUNITY_WHO_FOR).nullish().transform((v) => v ?? null),
    holidayType: optionalText(60),
  })
  .strict();

export const dealFinderPostBodySchema = z
  .object({
    deal: dealSchema,
    images: z
      .array(z.string().trim().max(2000).refine(isProxyOrHttpUrl, "Images must be uploaded images or http(s) links"))
      .max(10)
      .transform((list) => Array.from(new Set(list))),
    formValues: formValuesSchema,
  })
  .strict();

const idParams = z.object({ id: z.string().uuid() });

export const dealFinderPostBodyValidator = z.object({ body: dealFinderPostBodySchema });
export const dealFinderIdValidator = z.object({ params: idParams });
export const dealFinderUpdateValidator = z.object({ params: idParams, body: dealFinderPostBodySchema });

// The same feed params as GET /community-posts (one definition), plus the owner toggle.
const listQuery = z.object({
  ...communityFeedQueryShape,
  pageSize: z.coerce.number().int().min(1).max(DEAL_FINDER_MAX_PAGE_SIZE).optional(),
  owner: z.enum(DEAL_FINDER_OWNERS).optional(),
});

export const dealFinderListValidator = z.object({ query: listQuery });

export const dealFinderPresignValidator = z.object({
  body: z
    .object({
      files: z
        .array(
          z.object({
            filename: z.string().min(1, "filename is required").max(255),
            size: z.number().int().positive("size is required").max(DEAL_FINDER_MAX_IMAGE_BYTES, "Each image must be 10 MB or smaller"),
            contentType: z.enum(ALLOWED_IMAGE_MIME_TYPES, {
              errorMap: () => ({ message: `contentType must be one of: ${ALLOWED_IMAGE_MIME_TYPES.join(", ")}` }),
            }),
          }),
        )
        .min(1, "At least one file is required")
        .max(10, "At most 10 files may be presigned at once"),
    })
    .strict(),
});

export type DealFinderPresignBody = z.infer<typeof dealFinderPresignValidator>["body"];

/** Query -> typed filters (defaults: page 1, 24 per page, owner=all). Assumes the validator already passed. */
export function parseDealFinderListQuery(query: unknown): DealFinderFeedFilters {
  const q = listQuery.parse(query);
  return { ...toFeedFilters(q, DEAL_FINDER_DEFAULT_PAGE_SIZE), owner: q.owner ?? "all" };
}

/** Parses one wire body into the cleaned input (throws ZodError). */
export function parseDealFinderPostBody(body: unknown): DealFinderPostInput {
  return dealFinderPostBodySchema.parse(body);
}
