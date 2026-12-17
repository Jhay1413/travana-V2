import { z } from "zod";
import { COMMUNITY_CAPTION_MAX, COMMUNITY_HOOK_MAX, COMMUNITY_WHO_FOR } from "@shared/community/community-feed.contract";
import type { CommunityPostInput } from "./community-post-ingest.types";

// PROVISIONAL contract: the body fields below AND the request signing string are not confirmed with the scraper yet.
// Signing: see the comment on CommunityPostInput (community-post-ingest.types.ts): `${ts}.${METHOD}.${originalUrl}.${rawBody}`.

/** Removes HTML tags and common entities, collapses whitespace. Output is plain text (never rendered as HTML). */
export function stripHtml(value: string): string {
  return value
    .replace(/<(script|style)[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    // A decoded "<" or ">" could re-form a tag: drop any leftovers.
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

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

/**
 * PROVISIONAL body of PUT /ingest/community-posts/:externalId (the scraper's real spec is not known yet).
 * Keep in step with CommunityPostInput; strict so an unexpected key is refused loudly instead of silently dropped.
 */
export const communityPostBodySchema = z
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
    images: z
      .array(httpsUrl(2000))
      .max(10)
      .optional()
      .transform((list) => Array.from(new Set(list ?? []))),
    sourceUpdatedAt: z
      .string()
      .datetime({ offset: true })
      .nullish()
      .transform((v) => (v ? new Date(v) : null)),
  })
  .strict();

export const externalIdSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._:~-]+$/, "externalId may only contain letters, digits and . _ : ~ -");

export const upsertCommunityPostSchema = z.object({
  params: z.object({ externalId: externalIdSchema }),
  body: communityPostBodySchema,
});

export const withdrawCommunityPostSchema = z.object({
  params: z.object({ externalId: externalIdSchema }),
});

export const COMMUNITY_POST_BATCH_MAX = 50;

/** Items are checked one by one in the service so a bad item never fails the rest of the batch. */
export const batchCommunityPostSchema = z.object({
  body: z.object({ items: z.array(z.unknown()).min(1).max(COMMUNITY_POST_BATCH_MAX) }).strict(),
});

const batchItemSchema = z.object({ externalId: externalIdSchema }).passthrough();

/** Parses one wire body into the cleaned input (throws ZodError). */
export function parseCommunityPostBody(body: unknown): CommunityPostInput {
  return communityPostBodySchema.parse(body);
}

export type ParsedBatchItem =
  | { ok: true; externalId: string; input: CommunityPostInput; raw: unknown }
  | { ok: false; externalId: string | null; error: string };

/** Splits one batch element into its externalId and body and validates both. */
export function parseBatchItem(item: unknown): ParsedBatchItem {
  const head = batchItemSchema.safeParse(item);
  if (!head.success) {
    const candidate = typeof item === "object" && item !== null ? (item as { externalId?: unknown }).externalId : null;
    return { ok: false, externalId: typeof candidate === "string" ? candidate : null, error: head.error.errors[0]?.message ?? "Invalid item" };
  }
  const { externalId, ...rest } = head.data;
  const body = communityPostBodySchema.safeParse(rest);
  if (!body.success) {
    const issue = body.error.errors[0];
    return { ok: false, externalId, error: `${issue?.path.join(".") || "body"}: ${issue?.message ?? "Invalid"}` };
  }
  return { ok: true, externalId, input: body.data, raw: rest };
}
