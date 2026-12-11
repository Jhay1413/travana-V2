import { z } from "zod";
import { LIMITS } from "@shared/messages/message-centre.contract";
import { QUICK_REPLY_DETAILS, REPLY_CHANNELS } from "./quick-replies.types";

const NAMED_TOKEN = /\{\{\s*([a-z_]+)\s*\}\}/g;

const body = z
  .string()
  .trim()
  .min(1, "Write the reply")
  .max(LIMITS.replyBody, `Keep the reply under ${LIMITS.replyBody} characters`)
  .superRefine((text, ctx) => {
    const allowed: readonly string[] = QUICK_REPLY_DETAILS;
    const unknown = [...text.matchAll(NAMED_TOKEN)].map((m) => m[1]).filter((k) => !allowed.includes(k));
    // Anything else in {{ }} is refused so no raw token reaches a customer.
    if (unknown.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A ready-made reply can only use first name, destination, departure date, agent name and shop phone",
      });
    }
  });

const quickReplyBody = z
  .object({
    title: z.string().trim().min(1, "Give the reply a title").max(LIMITS.replyTitle, `Keep the title under ${LIMITS.replyTitle} characters`),
    body,
    channels: z
      .array(z.enum(["whatsapp", "messenger", "instagram", "portal"]))
      .min(1, "Choose at least one channel")
      .transform((list) => REPLY_CHANNELS.filter((c) => list.includes(c))),
    visibility: z.enum(["team", "me"]),
  })
  .strict();

const idParam = z.object({ id: z.string().uuid("Invalid reply id") });

export const createQuickReplyValidator = z.object({ body: quickReplyBody });
export const updateQuickReplyValidator = z.object({ params: idParam, body: quickReplyBody });
export const deleteQuickReplyValidator = z.object({ params: idParam });

export const availableQuickRepliesValidator = z.object({
  query: z.object({ channel: z.enum(["whatsapp", "messenger", "instagram", "portal"]).optional() }),
});

export const renderQuickReplyValidator = z.object({
  params: idParam,
  body: z
    .object({
      conversationId: z.string().trim().min(1, "Invalid conversation id").max(200).optional(),
      clientId: z.string().uuid("Invalid client id").optional(),
    })
    .strict()
    .refine((b) => !!b.conversationId || !!b.clientId, { message: "Say which conversation or client the reply is for" }),
});
