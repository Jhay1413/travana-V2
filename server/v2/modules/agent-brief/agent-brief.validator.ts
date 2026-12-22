import { z } from "zod";
import { AGENT_BRIEF_NOTE_MAX } from "@shared/agent-brief/agent-brief.contract";

const userIdParam = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, "Invalid agent id");

export const getAgentBriefValidator = z.object({
  params: z.object({ userId: userIdParam }),
  query: z.object({
    day: z.enum(["today", "yesterday"]).default("today"),
  }),
});

export const getNoteValidator = z.object({
  params: z.object({ userId: userIdParam }),
});

export const saveNoteValidator = z.object({
  params: z.object({ userId: userIdParam }),
  body: z.object({
    body: z.string().max(AGENT_BRIEF_NOTE_MAX, `Notes can be at most ${AGENT_BRIEF_NOTE_MAX} characters`),
  }),
});

export type GetAgentBriefQuery = z.infer<typeof getAgentBriefValidator>["query"];
export type SaveNoteBody = z.infer<typeof saveNoteValidator>["body"];
