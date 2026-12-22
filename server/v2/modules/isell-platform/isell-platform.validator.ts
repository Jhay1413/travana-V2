import { z } from "zod";

// Super Admin: the platform Grok Bot's token. Strict, so an unknown field (never a password) is a 400.
export const createPlatformTokenValidator = z.object({
  body: z.object({ name: z.string().trim().min(1, "Name is required").max(80, "Name can be up to 80 characters") }).strict(),
});

export const platformTokenIdValidator = z.object({
  params: z.object({ id: z.string().uuid() }),
});
