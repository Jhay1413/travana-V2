import { z } from "zod";
import { isGsmSafe } from "@shared/messages/details";
import { AUTO_MESSAGE_KEYS } from "./auto-messages.registry";

const keyParam = z.object({ key: z.enum(AUTO_MESSAGE_KEYS) });

export const keyParamsValidator = z.object({ params: keyParam });

/** Days: a whole number 0..365 here; each message's own range is checked in the service. */
const days = z.number({ invalid_type_error: "Enter a number of days" }).int("Enter a whole number of days").min(0, "Enter a number of days from 0 to 365").max(365, "Enter a number of days from 0 to 365");

const smsBody = z
  .string()
  .trim()
  .min(1, "Write the text message first")
  .max(480, "A text message can be up to 480 characters")
  .refine(isGsmSafe, "Use plain characters only (no emoji or curly quotes) so the text message sends as a normal text");

export const updateAutoMessageValidator = z.object({
  params: keyParam,
  body: z
    .object({
      days: days.optional(),
      channel: z.enum(["whatsapp", "sms"]).optional(),
      template: z
        .object({
          name: z.string().min(1).max(512).regex(/^[a-z0-9_]+$/, "Template name may only contain a-z, 0-9 and _"),
          channelId: z.string().min(1),
          language: z.string().min(2).max(10),
        })
        .strict()
        .nullable()
        .optional(),
      smsBody: smsBody.optional(),
      sendAs: z.enum(["shop", "agent"]).optional(),
    })
    .strict()
    .refine((b) => Object.values(b).some((v) => v !== undefined), "Nothing to change"),
});

export const switchValidator = z.object({ params: keyParam, body: z.object({ on: z.boolean() }).strict() });

export const quietHoursValidator = z.object({ body: z.object({ on: z.boolean() }).strict() });
