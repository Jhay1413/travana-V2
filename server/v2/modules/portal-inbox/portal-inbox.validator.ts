import { z } from "zod";
import { clientIdFromPortalConversationId } from "../../utils/portal-conversation-id";
import { PORTAL_MESSAGE_MAX_LENGTH } from "../portal/portal.validator";
import {
  DEFAULT_MESSAGE_PAGE_SIZE,
  DEFAULT_PAGE_SIZE,
  MAX_MESSAGE_PAGE_SIZE,
  MAX_PAGE_SIZE,
  type PortalInboxListParams,
  type PortalListStatus,
} from "./portal-inbox.types";

// "portal:<client uuid>" only. Anything else is a malformed id (400); a well-formed id that is not this agency's is a 404
// in the service.
const conversationId = z
  .string()
  .trim()
  .refine((v) => clientIdFromPortalConversationId(v) !== null, "Invalid portal conversation id");

const idParams = z.object({ conversation_id: conversationId });

export const portalConversationIdParamValidator = z.object({ params: idParams });

const queryBool = z.union([z.boolean(), z.enum(["true", "false"])]).transform((v) => v === true || v === "true");
const uuid = z.string().uuid();

// NOTE: validate() does not write parsed values back to req.query, so the controller runs the same schema again
// (parseListQuery) to get the coerced values.
const listQuery = z
  .object({
    page: z.coerce.number().int().positive().optional(),
    page_size: z.coerce.number().int().positive().max(MAX_PAGE_SIZE).optional(),
    pageSize: z.coerce.number().int().positive().max(MAX_PAGE_SIZE).optional(),
    // The Inbox's tab names: "closed" is Done.
    status: z.enum(["open", "snoozed", "done", "closed"]).optional(),
    assigned_to: z.string().max(64).optional(),
    assignedTo: z.string().max(64).optional(),
    unread: queryBool.optional(),
    search: z.string().max(200).optional(),
    client_id: uuid.optional(),
    clientId: uuid.optional(),
  })
  .passthrough();

export const listPortalConversationsQueryValidator = z.object({ query: listQuery });

export function parseListQuery(query: unknown): PortalInboxListParams {
  const q = listQuery.parse(query);
  const status: PortalListStatus | undefined = q.status === "closed" ? "done" : q.status;
  return {
    page: q.page ?? 1,
    pageSize: q.page_size ?? q.pageSize ?? DEFAULT_PAGE_SIZE,
    status,
    assignedTo: q.assigned_to ?? q.assignedTo ?? undefined,
    unread: q.unread,
    search: q.search?.trim() || undefined,
    clientId: (q.client_id ?? q.clientId)?.toLowerCase(),
  };
}

const messagesQuery = z.object({
  limit: z.coerce.number().int().positive().max(MAX_MESSAGE_PAGE_SIZE).optional(),
  page_size: z.coerce.number().int().positive().max(MAX_MESSAGE_PAGE_SIZE).optional(),
  // The id of the oldest message already loaded; only older ones come back.
  before: uuid.optional(),
});

export const listPortalMessagesValidator = z.object({ params: idParams, query: messagesQuery.passthrough() });

export function parseMessagesQuery(query: unknown): { limit: number; before?: string } {
  const q = messagesQuery.parse(query);
  return { limit: q.limit ?? q.page_size ?? DEFAULT_MESSAGE_PAGE_SIZE, before: q.before?.toLowerCase() };
}

export const replyPortalConversationValidator = z.object({
  params: idParams,
  body: z.object({
    text: z
      .string({ required_error: "Message text required", invalid_type_error: "Message text required" })
      .trim()
      .min(1, "Message text required")
      .max(PORTAL_MESSAGE_MAX_LENGTH, "That message is too long. Please keep it under 5,000 characters."),
  }),
});

export const assignPortalConversationValidator = z.object({
  params: idParams.extend({ user_id: z.string().trim().min(1, "user_id is required").max(64) }),
});

export const snoozePortalConversationValidator = z.object({
  params: idParams,
  body: z.object({
    snoozed_until: z
      .string({ required_error: "snoozed_until is required", invalid_type_error: "snoozed_until is required" })
      .datetime({ offset: true, message: "snoozed_until must be an ISO date-time" }),
  }),
});

export const setPortalConversationTypeValidator = z.object({
  params: idParams,
  body: z.object({
    // "" clears it, like the Inbox's PATCH.
    conversation_type: z.union([z.enum(["sales", "admin"]), z.literal(""), z.null()], {
      errorMap: () => ({ message: 'conversation_type must be "sales", "admin" or null' }),
    }),
  }),
});
