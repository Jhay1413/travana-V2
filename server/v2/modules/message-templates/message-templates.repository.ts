import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { whatsappTemplateDrafts, type WhatsappTemplateDraft, type WhatsappTemplateDraftState } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import type { DraftPatch, DraftStateChange, DraftWriteFields } from "./message-templates.types";

// Repository: template versions authored on the Messages page (whatsapp_template_drafts). Every query carries the org id.

const t = whatsappTemplateDrafts;

/** Postgres "undefined_table" (42P01), possibly wrapped by the driver. */
function isMissingRelation(err: unknown): boolean {
  const codeOf = (e: unknown): unknown => (typeof e === "object" && e !== null ? (e as { code?: unknown }).code : undefined);
  const cause = typeof err === "object" && err !== null ? (err as { cause?: unknown }).cause : undefined;
  return codeOf(err) === "42P01" || codeOf(cause) === "42P01";
}

/** Before the table exists a read means "no drafts"; a write cannot be done. */
async function read<T>(run: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (isMissingRelation(err)) return empty;
    throw err;
  }
}

async function write<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (isMissingRelation(err)) {
      throw new AppError("Templates can't be saved until the latest database update has been applied.", 503);
    }
    throw err;
  }
}

const notSuperseded = ne(t.state, "superseded");

export const messageTemplatesRepository = {
  /** Every version for this number that is not hidden, oldest first. */
  listActive(orgId: string, channelId: string): Promise<WhatsappTemplateDraft[]> {
    return read(
      () => db.select().from(t).where(and(eq(t.orgId, orgId), eq(t.channelId, channelId), notSuperseded)).orderBy(t.createdAt),
      [],
    );
  },

  /** Hidden (superseded) names for this number, lower-cased. */
  async listSupersededNames(orgId: string, channelId: string): Promise<string[]> {
    const rows = await read(
      () => db.select({ name: t.name }).from(t).where(and(eq(t.orgId, orgId), eq(t.channelId, channelId), eq(t.state, "superseded"))),
      [] as { name: string }[],
    );
    return rows.map((r) => r.name.toLowerCase());
  },

  async findById(orgId: string, id: string): Promise<WhatsappTemplateDraft | null> {
    const rows = await read(() => db.select().from(t).where(and(eq(t.orgId, orgId), eq(t.id, id))).limit(1), []);
    return rows[0] ?? null;
  },

  async findActiveByName(orgId: string, channelId: string, name: string): Promise<WhatsappTemplateDraft | null> {
    const rows = await read(
      () => db.select().from(t).where(and(eq(t.orgId, orgId), eq(t.channelId, channelId), sql`lower(${t.name}) = ${name.toLowerCase()}`, notSuperseded)).limit(1),
      [],
    );
    return rows[0] ?? null;
  },

  /** Names (lower-cased) of every version ever authored under a base name, hidden ones included. */
  async listNamesByBase(orgId: string, channelId: string, baseName: string): Promise<{ name: string; version: number }[]> {
    return read(
      () => db.select({ name: t.name, version: t.version }).from(t).where(and(eq(t.orgId, orgId), eq(t.channelId, channelId), eq(t.baseName, baseName))),
      [],
    );
  },

  async insert(orgId: string, fields: DraftWriteFields, state: WhatsappTemplateDraftState, userId: string | null, templateId?: string | null): Promise<WhatsappTemplateDraft> {
    return write(async () => {
      const [row] = await db
        .insert(t)
        .values({
          orgId,
          channelId: fields.channelId,
          name: fields.name,
          baseName: fields.baseName,
          version: fields.version,
          category: fields.category,
          language: fields.language,
          headerText: fields.headerText,
          bodyText: fields.bodyText,
          footerText: fields.footerText,
          buttonText: fields.buttonText,
          details: fields.details,
          replacesTemplateName: fields.replacesTemplateName,
          state,
          submittedTemplateId: templateId ?? null,
          createdBy: userId,
          updatedBy: userId,
        })
        .returning();
      return row;
    });
  },

  async updateContent(orgId: string, id: string, patch: DraftPatch, userId: string | null): Promise<WhatsappTemplateDraft | null> {
    return write(async () => {
      const [row] = await db
        .update(t)
        .set({
          name: patch.name,
          baseName: patch.baseName,
          version: patch.version,
          category: patch.category,
          headerText: patch.headerText,
          bodyText: patch.bodyText,
          footerText: patch.footerText,
          buttonText: patch.buttonText,
          details: patch.details,
          state: "draft",
          rejectionReason: null,
          updatedBy: userId,
          updatedAt: new Date(),
        })
        .where(and(eq(t.orgId, orgId), eq(t.id, id)))
        .returning();
      return row ?? null;
    });
  },

  async setDetails(orgId: string, id: string, details: string[], userId: string | null): Promise<WhatsappTemplateDraft | null> {
    return write(async () => {
      const [row] = await db
        .update(t)
        .set({ details, updatedBy: userId, updatedAt: new Date() })
        .where(and(eq(t.orgId, orgId), eq(t.id, id)))
        .returning();
      return row ?? null;
    });
  },

  async setName(orgId: string, id: string, name: string, version: number): Promise<WhatsappTemplateDraft | null> {
    return write(async () => {
      const [row] = await db.update(t).set({ name, version, updatedAt: new Date() }).where(and(eq(t.orgId, orgId), eq(t.id, id))).returning();
      return row ?? null;
    });
  },

  async setState(orgId: string, id: string, change: DraftStateChange): Promise<WhatsappTemplateDraft | null> {
    return write(async () => {
      const set: Partial<typeof t.$inferInsert> = { state: change.state, updatedAt: new Date() };
      if (change.submittedTemplateId !== undefined) set.submittedTemplateId = change.submittedTemplateId;
      if (change.rejectionReason !== undefined) set.rejectionReason = change.rejectionReason;
      const [row] = await db.update(t).set(set).where(and(eq(t.orgId, orgId), eq(t.id, id))).returning();
      return row ?? null;
    });
  },

  /** Hides these versions from the list (state superseded). */
  async markSuperseded(orgId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await write(() => db.update(t).set({ state: "superseded", updatedAt: new Date() }).where(and(eq(t.orgId, orgId), inArray(t.id, ids))));
  },

  /** Removes a draft; only rows still waiting to be sent (or rejected) can go. */
  async deleteDraft(orgId: string, id: string): Promise<boolean> {
    return write(async () => {
      const rows = await db
        .delete(t)
        .where(and(eq(t.orgId, orgId), eq(t.id, id), inArray(t.state, ["draft", "rejected"])))
        .returning({ id: t.id });
      return rows.length > 0;
    });
  },

  /** Removes the versions of a template that was deleted at the provider, and frees any edit that pointed at it. */
  async removeByName(orgId: string, channelId: string, name: string): Promise<void> {
    await write(async () => {
      const lower = name.toLowerCase();
      await db
        .update(t)
        .set({ replacesTemplateName: null, updatedAt: new Date() })
        .where(and(eq(t.orgId, orgId), eq(t.channelId, channelId), sql`lower(${t.replacesTemplateName}) = ${lower}`));
      await db.delete(t).where(and(eq(t.orgId, orgId), eq(t.channelId, channelId), sql`lower(${t.name}) = ${lower}`));
    });
  },
};
