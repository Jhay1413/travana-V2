import { z } from "zod";

const idParams = z.object({ id: z.string().uuid() });
const personName = z.string().trim().min(1, "Name is required").max(100);
/** bcrypt only reads the first 72 bytes, so a longer password would be silently cut short: refuse it instead. */
const password = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .refine((v) => Buffer.byteLength(v, "utf8") <= 72, "Password must be at most 72 bytes");

export const createDealFinderValidator = z.object({
  body: z
    .object({
      firstName: personName,
      lastName: personName,
      email: z.string().trim().toLowerCase().email("A valid email is required").max(254),
      password,
    })
    .strict(),
});

export const dealFinderIdParamValidator = z.object({ params: idParams });

export const deactivateDealFinderValidator = z.object({
  params: idParams,
  body: z.object({ reason: z.string().trim().max(500).optional() }).strict().optional(),
});

export const setDealFinderPasswordValidator = z.object({
  params: idParams,
  body: z.object({ password }).strict(),
});

/** The optional reason of a deactivation, cleaned (trimmed, empty = none). */
export function parseDeactivateReason(body: unknown): string | undefined {
  const parsed = deactivateDealFinderValidator.shape.body.parse(body);
  return parsed?.reason || undefined;
}

/** Cleaned body of the create call (validate() only checks it; the transforms run here). */
export function parseCreateDealFinderBody(body: unknown): z.infer<typeof createDealFinderValidator>["body"] {
  return createDealFinderValidator.shape.body.parse(body);
}
