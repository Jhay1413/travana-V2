import { z } from "zod";

export const saveGrokRoutineValidator = z.object({
  body: z.object({
    // The https and public-address rules need a DNS lookup, so the service enforces them; this keeps the shape sane.
    // Blank or null clears it. (validate() does not write parsed values back: the controller trims and maps blank to null.)
    webhook_url: z
      .string()
      .max(2000, "Webhook URL is too long")
      .refine((v) => v.trim() === "" || v.trim().startsWith("https://"), "Webhook URL must start with https://")
      .nullish(),
    // Write-only: omit it to keep the stored secret.
    secret: z.string().min(16, "The secret must be at least 16 characters").max(200, "The secret can be up to 200 characters").optional(),
    enabled: z.boolean({ required_error: "enabled is required", invalid_type_error: "enabled must be true or false" }),
  }),
});
