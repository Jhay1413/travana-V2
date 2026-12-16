import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { DEAL_FINDER_ROLE, community_posts, user } from "@shared/schema";
import type { User } from "@shared/schema";
import type { DealFinderAccountRow } from "./deal-finder.types";

/** A sensible ceiling for the Super Admin list (there are a handful of deal finders). */
export const DEAL_FINDER_ADMIN_LIST_LIMIT = 500;

/** Deal finder accounts for the Super Admin page. Always filtered to role 'deal_finder': no other account is ever touched. */
export const dealFinderAdminRepository = {
  async list(): Promise<DealFinderAccountRow[]> {
    return db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        banned: sql<boolean>`COALESCE(${user.banned}, false)`,
        createdAt: user.createdAt,
        lastActiveAt: user.lastActiveAt,
        // The outer column is written out in full: inside the subquery drizzle would print a bare "id", which reads as community_posts.id.
        postCount: sql<number>`(SELECT count(*)::int FROM ${community_posts} WHERE ${community_posts.created_by} = "user"."id" AND ${community_posts.status} <> 'withdrawn' AND ${community_posts.withdrawn_at} IS NULL)`,
      })
      .from(user)
      .where(eq(user.role, DEAL_FINDER_ROLE))
      .orderBy(desc(user.createdAt))
      .limit(DEAL_FINDER_ADMIN_LIST_LIMIT);
  },

  async findByEmail(email: string): Promise<User | null> {
    const [row] = await db.select().from(user).where(sql`lower(${user.email}) = lower(${email})`).limit(1);
    return row ?? null;
  },

  /** The Deal finder with this id, else null (any other kind of account is invisible here). */
  async findById(id: string): Promise<User | null> {
    const [row] = await db.select().from(user).where(and(eq(user.id, id), eq(user.role, DEAL_FINDER_ROLE))).limit(1);
    return row ?? null;
  },

  /** Inserts the account: no agency, email counted as verified. Throws a unique violation when the email exists. */
  async insert(values: {
    id: string;
    name: string;
    firstName: string;
    lastName: string;
    email: string;
    passwordHash: string;
  }): Promise<User> {
    const [row] = await db
      .insert(user)
      .values({
        id: values.id,
        name: values.name,
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email,
        emailVerified: true,
        role: DEAL_FINDER_ROLE,
        phoneNumber: "",
        orgId: null,
        orgRole: null,
        password: values.passwordHash,
      })
      .returning();
    return row;
  },

  /** Null = no Deal finder with this id. */
  async setBanned(id: string, banned: boolean, reason: string | null): Promise<User | null> {
    const [row] = await db
      .update(user)
      .set({ banned, banReason: banned ? reason : null, banExpires: null, updatedAt: new Date() })
      .where(and(eq(user.id, id), eq(user.role, DEAL_FINDER_ROLE)))
      .returning();
    return row ?? null;
  },

  async setPasswordHash(id: string, passwordHash: string): Promise<User | null> {
    const [row] = await db
      .update(user)
      .set({ password: passwordHash, resetToken: null, resetTokenExpiry: null, updatedAt: new Date() })
      .where(and(eq(user.id, id), eq(user.role, DEAL_FINDER_ROLE)))
      .returning();
    return row ?? null;
  },
};
