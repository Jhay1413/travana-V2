import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { User } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import { isUniqueViolation } from "../../utils/pg-errors";
import type { RequestActor } from "../../utils/request-actor";
import { platformAdminAuditRepository } from "../platform-admin/platform-admin-audit.repository";
import { userAccessService } from "../user/user-access.service";
import { dealFinderAdminRepository } from "./deal-finder-admin.repository";
import type { CreateDealFinderInput, DealFinderAccountItem } from "./deal-finder.types";

const NOT_FOUND = "Deal finder not found";
const BCRYPT_ROUNDS = 10;

type Actor = Pick<RequestActor, "userId" | "ipAddress" | "userAgent">;

/** The mutation already succeeded: an audit-write failure is logged, never rolled back (same as the other Super Admin actions). */
async function audit(actor: Actor, action: string, targetUserId: string, metadata: Record<string, unknown> = {}): Promise<void> {
  try {
    await platformAdminAuditRepository.create({
      actorUserId: actor.userId,
      action,
      targetOrgId: null,
      targetUserId,
      metadata,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  } catch (err) {
    console.error("[deal-finder-admin] audit write failed:", err);
  }
}

export const dealFinderAdminService = {
  async list(): Promise<DealFinderAccountItem[]> {
    const rows = await dealFinderAdminRepository.list();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      banned: Boolean(row.banned),
      createdAt: row.createdAt.toISOString(),
      lastActiveAt: row.lastActiveAt ? row.lastActiveAt.toISOString() : null,
      postCount: Number(row.postCount),
    }));
  },

  /** Creates a login with no agency. The email counts as verified (no verification mail); the password is bcrypt-hashed like every other. */
  async create(actor: Actor, input: CreateDealFinderInput): Promise<{ id: string; name: string; email: string }> {
    const email = input.email.trim().toLowerCase();
    if (await dealFinderAdminRepository.findByEmail(email)) throw new AppError("An account with this email already exists", 409);
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const firstName = input.firstName.trim();
    const lastName = input.lastName.trim();
    let created: User;
    try {
      created = await dealFinderAdminRepository.insert({
        id: randomUUID(),
        name: `${firstName} ${lastName}`.trim(),
        firstName,
        lastName,
        email,
        passwordHash,
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new AppError("An account with this email already exists", 409);
      throw err;
    }
    await audit(actor, "deal_finder.create", created.id, { email: created.email });
    return { id: created.id, name: created.name, email: created.email };
  },

  /** Bans the account and ends its sessions and live streams at once. 404 unless it is a Deal finder. */
  async deactivate(actor: Actor, id: string, reason?: string): Promise<{ id: string; banned: true }> {
    const updated = await dealFinderAdminRepository.setBanned(id, true, reason || "Deactivated by platform admin");
    if (!updated) throw new AppError(NOT_FOUND, 404);
    const sessionsDeleted = await userAccessService.revokeAccess(id);
    await audit(actor, "deal_finder.deactivate", id, { reason: reason ?? null, sessionsDeleted });
    return { id, banned: true };
  },

  async reactivate(actor: Actor, id: string): Promise<{ id: string; banned: false }> {
    const updated = await dealFinderAdminRepository.setBanned(id, false, null);
    if (!updated) throw new AppError(NOT_FOUND, 404);
    await audit(actor, "deal_finder.reactivate", id);
    return { id, banned: false };
  },

  /** Sets a new password and signs the person out everywhere. The password is never logged or audited. */
  async setPassword(actor: Actor, id: string, password: string): Promise<{ id: string }> {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const updated = await dealFinderAdminRepository.setPasswordHash(id, passwordHash);
    if (!updated) throw new AppError(NOT_FOUND, 404);
    const sessionsDeleted = await userAccessService.revokeAccess(id);
    await audit(actor, "deal_finder.password_reset", id, { sessionsDeleted });
    return { id };
  },
};
