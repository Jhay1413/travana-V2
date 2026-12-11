import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { orgMessageSettings, quote, transaction } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import { quotePublicRepository } from "../quote/quote-public.repository";
import type { QuoteMessageRow } from "./quote-message.types";

function codeOf(err: unknown): unknown {
  return typeof err === "object" && err !== null ? (err as { code?: unknown }).code : undefined;
}

/** Postgres 42P01: the settings table is not in the database yet (the driver may wrap it as `cause`). */
export function isUndefinedTable(err: unknown): boolean {
  if (codeOf(err) === "42P01") return true;
  const cause = typeof err === "object" && err !== null ? (err as { cause?: unknown }).cause : undefined;
  return cause !== undefined && cause !== err && isUndefinedTable(cause);
}

const columns = {
  body: orgMessageSettings.quoteMessageBody,
  signOffAgent: orgMessageSettings.quoteSignOffAgent,
  linkDays: orgMessageSettings.quoteLinkDays,
};

// Database access for the quote message settings. Every read treats a missing table as "no row", so a database that
// has not been migrated yet behaves exactly as before.
export const quoteMessageRepository = {
  /** The agency's saved settings, or null when it has none (or the table does not exist yet). */
  async findByOrg(orgId: string): Promise<QuoteMessageRow | null> {
    try {
      const [row] = await db.select(columns).from(orgMessageSettings).where(eq(orgMessageSettings.orgId, orgId)).limit(1);
      return row ?? null;
    } catch (err) {
      if (isUndefinedTable(err)) return null;
      throw err;
    }
  },

  /** Creates or updates only the quote columns of the agency's single row; quiet hours are left as they are. */
  async upsert(orgId: string, input: { body: string | null; signOffAgent: boolean; linkDays: number }, userId: string | null): Promise<QuoteMessageRow> {
    const values = {
      quoteMessageBody: input.body,
      quoteSignOffAgent: input.signOffAgent,
      quoteLinkDays: input.linkDays,
      updatedBy: userId,
      updatedAt: new Date(),
    };
    try {
      const [row] = await db
        .insert(orgMessageSettings)
        .values({ orgId, ...values })
        .onConflictDoUpdate({ target: orgMessageSettings.orgId, set: values })
        .returning(columns);
      return row as QuoteMessageRow;
    } catch (err) {
      if (isUndefinedTable(err)) throw new AppError("Message settings can't be saved until the latest database update has been applied.", 503);
      throw err;
    }
  },

  /** The agency that owns the quote (via its deal), for the end-of-link lookup at send time. */
  async findOrgIdByQuote(quoteId: string): Promise<string | null> {
    const [row] = await db
      .select({ orgId: transaction.org_id })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(eq(quote.id, quoteId))
      .limit(1);
    return row?.orgId ?? null;
  },

  /** The quote's destination name, for a message that uses {{destination}}. */
  async findDestination(quoteId: string): Promise<string | null> {
    const info = await quotePublicRepository.findNotifyInfo(quoteId);
    return info?.destinationName ?? null;
  },
};
