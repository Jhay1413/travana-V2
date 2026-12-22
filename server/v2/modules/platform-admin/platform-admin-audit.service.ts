import type { RequestActor } from "../../utils/request-actor";
import { platformAdminAuditRepository } from "./platform-admin-audit.repository";

/**
 * Writes one Super Admin audit row. The change already happened, so a failed audit write is logged and never undoes it
 * (the same rule as every other platform-admin action). `metadata` must never hold a token, a secret or a webhook address.
 */
export async function recordPlatformBotAudit(action: string, targetOrgId: string | null, metadata: Record<string, unknown>): Promise<void> {
  try {
    await platformAdminAuditRepository.create({ actorUserId: null, action, targetOrgId, targetUserId: null, metadata: { ...metadata, via: "platform_bot" }, ipAddress: null, userAgent: null });
  } catch (err) {
    console.error("[platform-admin] audit write failed:", err);
  }
}

export async function recordPlatformAudit(actor: RequestActor, action: string, targetOrgId: string | null, metadata: Record<string, unknown>): Promise<void> {
  try {
    await platformAdminAuditRepository.create({
      actorUserId: actor.userId,
      action,
      targetOrgId,
      targetUserId: null,
      metadata,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  } catch (err) {
    console.error("[platform-admin] audit write failed:", err);
  }
}
