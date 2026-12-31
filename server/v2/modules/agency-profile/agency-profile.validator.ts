import { z } from "zod";
import { agencyImageSlotSchema, agencyProfilePatchSchema } from "@shared/agency-profile/agency-profile.contract";

export const updateAgencyProfileSchema = z.object({
  body: agencyProfilePatchSchema,
});

export const uploadAgencyImageSchema = z.object({
  params: z.object({ slot: agencyImageSlotSchema }),
});

export const deleteStagedImageSchema = z.object({
  query: z.object({ url: z.string().min(1, "url is required") }),
});
