import { z } from "zod";
import { DETAIL_KEYS } from "@shared/messages/details";
import { LIMITS, type MessageDetailKey } from "@shared/messages/message-centre.contract";
import { TEMPLATE_NAME_PATTERN } from "@shared/messages/placeholders";

const uuid = z.string().uuid("That id is not valid");
const channelId = z.string().min(1, "Choose a WhatsApp number").max(200);

/** Details that WhatsApp templates can carry: every key except those nothing can fill in yet (shop phone, days to go). */
export const TEMPLATE_DETAIL_KEYS: readonly MessageDetailKey[] = DETAIL_KEYS.filter((k) => k !== "shop_phone" && k !== "days_to_go");
const detailKey = z.enum(TEMPLATE_DETAIL_KEYS as [MessageDetailKey, ...MessageDetailKey[]]);

const optionalText = (max: number, label: string) =>
  z.string().max(max, `${label} can be up to ${max} characters`).nullable().transform((v) => (v && v.trim() ? v : null));

export const draftBodySchema = z
  .object({
    channelId,
    name: z.string().regex(TEMPLATE_NAME_PATTERN, "Use only lowercase letters, numbers and underscores in the name."),
    category: z.enum(["UTILITY", "MARKETING"]),
    header: optionalText(LIMITS.header, "The header"),
    body: z.string().min(1, "Write a message").max(LIMITS.body, `The message can be up to ${LIMITS.body} characters`),
    footer: optionalText(LIMITS.footer, "The footer"),
    buttonText: optionalText(LIMITS.button, "The button"),
    details: z.array(detailKey).max(20),
    replacesTemplateName: z.string().regex(TEMPLATE_NAME_PATTERN).optional(),
  })
  .strict();

export type DraftBody = z.infer<typeof draftBodySchema>;

export const createDraftValidator = z.object({ body: draftBodySchema });
export const updateDraftValidator = z.object({ params: z.object({ draftId: uuid }), body: draftBodySchema });
export const draftIdValidator = z.object({ params: z.object({ draftId: uuid }) });

export const listTemplatesValidator = z.object({ query: z.object({ channelId }) });
export const syncTemplatesBodyValidator = z.object({ body: z.object({ channelId }).strict() });

export const liveDetailsValidator = z.object({
  params: z.object({ templateId: z.string().min(1).max(200) }),
  body: z.object({ channelId, details: z.array(detailKey).max(20) }).strict(),
});
export const liveIdValidator = z.object({
  params: z.object({ templateId: z.string().min(1).max(200) }),
  query: z.object({ channelId: channelId.optional() }),
});
