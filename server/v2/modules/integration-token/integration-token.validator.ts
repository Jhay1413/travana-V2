import { z } from "zod";

export const createIntegrationTokenValidator = z.object({
  body: z.object({
    name: z.string().trim().min(1, "Give the token a name").max(80, "Name can be up to 80 characters"),
  }),
});

export const revokeIntegrationTokenValidator = z.object({
  params: z.object({ id: z.string().uuid("id must be a valid id") }),
});
