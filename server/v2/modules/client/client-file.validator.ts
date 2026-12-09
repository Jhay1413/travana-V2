import { z } from "zod";

const ID = z.string().min(1, "id is required").max(100);

export const bookingUploadValidator = z.object({
  params: z.object({
    clientId: z.string().uuid("clientId must be a valid id"),
    bookingId: z.string().uuid("bookingId must be a valid id"),
  }),
});

export const updateFileValidator = z.object({
  params: z.object({ id: ID }),
  body: z
    .object({
      clientVisible: z.boolean().optional(),
      section: z.enum(["confirmation", "tickets", "boarding", "vouchers", "other"]).optional(),
    })
    .strict()
    .refine((b) => b.clientVisible !== undefined || b.section !== undefined, "Send clientVisible or section"),
});

export type UpdateFileBody = z.infer<typeof updateFileValidator>["body"];
