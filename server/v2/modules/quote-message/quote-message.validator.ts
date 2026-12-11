import { z } from "zod";
import { isGsmSafe } from "@shared/messages/details";
import { LIMITS } from "@shared/messages/message-centre.contract";
import { QUOTE_MESSAGE_DETAILS, QUOTE_MESSAGE_MAX } from "./quote-message.types";

const TOKEN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
const allowed: readonly string[] = QUOTE_MESSAGE_DETAILS;

/** Returns the first problem with a quote message body in plain words, or null when it is fine. */
export function quoteBodyProblem(body: string): string | null {
  if (body.trim().length < 1) return "Write the message";
  if (body.length > QUOTE_MESSAGE_MAX) return `The message can be up to ${QUOTE_MESSAGE_MAX} characters`;
  if (!isGsmSafe(body)) return "The message has a character a text message cannot carry. Use plain letters and punctuation";
  const used = Array.from(body.matchAll(TOKEN), (m) => m[1] as string);
  const unknown = used.find((key) => !allowed.includes(key));
  if (unknown) return `{${unknown}} cannot be used in this message`;
  if (!used.includes("quote_link")) return "The message must contain the quote link";
  return null;
}

const linkDays = z
  .number({ invalid_type_error: "Enter a number of days from 1 to 90", required_error: "Enter a number of days from 1 to 90" })
  .int("Enter a number of days from 1 to 90")
  .min(LIMITS.linkDaysMin, "Enter a number of days from 1 to 90")
  .max(LIMITS.linkDaysMax, "Enter a number of days from 1 to 90");

// PUT /api/v2/quote-message. The organisation always comes from the caller's scope, never the body.
export const saveQuoteMessageValidator = z.object({
  body: z
    .object({
      body: z.string({ required_error: "Write the message" }).superRefine((value, ctx) => {
        const problem = quoteBodyProblem(value);
        if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
      }),
      signOffWithAgentName: z.boolean({ required_error: "Choose whether to sign off with the agent's name" }),
      linkDays,
    })
    .strict(),
});

// GET /api/v2/quote-message/render
export const renderQuoteMessageValidator = z.object({
  query: z.object({
    quoteId: z.string().uuid("Invalid quote id"),
    clientId: z.string().uuid("Invalid client id"),
  }),
});

// POST /api/v2/quote-message/test: no recipient, ever. Anything in the body is refused.
export const testQuoteMessageValidator = z.object({ body: z.object({}).strict().optional() });
