import type { OrgIsellSettingsRow } from "@shared/schema";
import { ISELL_ERROR_CODES } from "@shared/isell-check/isell-check.contract";
import {
  LOGIN_NEEDED_MESSAGE,
  ISELL_PLATFORM_LIMITS,
  PLAN_DISABLED_MESSAGE,
  pausedMessage,
  planAllowsIsell,
  type AdminIsellPanel,
  type IsellMode,
  type IsellPauseReason,
  type OwnerIsellSettingsView,
} from "@shared/isell-check/isell-settings.contract";
import { AppError } from "../../utils/error-handler";
import { ukDateString } from "../../utils/london-dates";
import type { RequestActor } from "../../utils/request-actor";
import type { Scope } from "../../utils/scope";
import { activityLogService } from "../activity-log/activity-log.service";
import { notificationService } from "../notification/notification.service";
import { recordPlatformAudit, recordPlatformBotAudit } from "../platform-admin/platform-admin-audit.service";
import { isellCheckRepository } from "../isell-check/isell-check.repository";
import { isellCheckRequestRepository } from "../isell-check/isell-check-request.repository";
import { isellSettingsRepository } from "./isell-settings.repository";
import type { IsellSettingsUpdate, PauseSource, ResolvedIsellSettings } from "./isell-settings.types";

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** The page the owner reads about this (a notification's link). */
const OWNER_LINK = "/agency/integrations";

const NO_SETTINGS_MESSAGE = "iSell checks are switched off for this agency. Contact Travana support to switch them on.";

function cleanLabel(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  return t === "" ? null : t;
}

/** A Postgres unique violation (23505), directly or wrapped by the driver. */
function isUniqueViolation(err: unknown): boolean {
  const code = (e: unknown): unknown => (typeof e === "object" && e !== null && "code" in e ? (e as { code: unknown }).code : undefined);
  const cause = typeof err === "object" && err !== null && "cause" in err ? (err as { cause: unknown }).cause : undefined;
  return code(err) === "23505" || code(cause) === "23505";
}

/** The owner and Super Admin notices for the same agency and the same problem are sent once per this long. */
const NOTICE_THROTTLE_MS = 6 * 60 * 60_000;

async function requireOrg(orgId: string): Promise<string> {
  const org = await isellSettingsRepository.findOrgName(orgId);
  if (!org) throw new AppError("Organization not found", 404);
  return org.name;
}

/** The saved row, or the default: the agency's own Grok Bot when it has set one up, else off. */
async function resolve(orgId: string): Promise<ResolvedIsellSettings> {
  const [row, ownGrokSetUp] = await Promise.all([isellSettingsRepository.findByOrg(orgId), isellCheckRequestRepository.isGrokSetUp(orgId)]);
  const mode: IsellMode = row ? row.mode : ownGrokSetUp ? "byo_grok" : "off";
  // "Explicit" means a Super Admin chose the mode (setMode sets mode_explicit). A row created by saving or testing an iSell login
  // stores the default mode "off" but is NOT a decision to switch iSell off: treating any row as explicit made the owner's
  // card show "switched off" right after saving a login (seen live 22 Dec 2026).
  return { mode, explicit: row?.modeExplicit === true, ownGrokSetUp, row };
}

/** First write for an agency without a row must carry the derived mode, or a plain label change would switch its Grok off. */
function withInitialMode(current: ResolvedIsellSettings, patch: Partial<OrgIsellSettingsRow>): Partial<OrgIsellSettingsRow> {
  return current.row ? patch : { mode: current.mode, ...patch };
}

/**
 * A reader agency paused because iSell refused or locked the login stays paused until a NEW login is saved or a Test login
 * passes (resuming with the same refused login would only get the account locked).
 */
function needsNewLogin(row: OrgIsellSettingsRow): boolean {
  if (row.pausedReason !== "bad_login" && row.pausedReason !== "locked" && row.pausedReason !== "wrong_agency") return false;
  const since = row.pausedAt?.getTime() ?? 0;
  const newLogin = (row.credentialsSetAt?.getTime() ?? 0) > since;
  const passed = (row.lastLoginOkAt?.getTime() ?? 0) > since;
  return !newLogin && !passed;
}

async function notifyPaused(orgId: string, orgName: string, reason: IsellPauseReason, now: Date): Promise<void> {
  const [owners, admins] = await Promise.all([isellSettingsRepository.listOwnerUserIds(orgId), isellSettingsRepository.listPlatformAdminUserIds()]);
  const send = async (userId: string, title: string, message: string, link: string): Promise<void> => {
    try {
      // One notice per person, agency and problem per 6 hours (a flapping login must not flood anyone).
      if (await isellSettingsRepository.hasRecentPausedNotice(userId, title, message, new Date(now.getTime() - NOTICE_THROTTLE_MS))) return;
      await notificationService.create({ userId, type: "isell_paused", title, message, link, read: false });
    } catch (err) {
      // A notification that cannot be stored never undoes the pause.
      console.error("[isell-settings] notification failed:", err instanceof Error ? err.message : "unknown error");
    }
  };
  await Promise.all([
    ...owners.map((id) => send(id, "iSell checks paused", `${pausedMessage(reason)}. Your bookings keep their last check until it is resumed.`, OWNER_LINK)),
    ...admins.map((id) => send(id, `iSell paused for ${orgName}`, pausedMessage(reason), `/platform-admin/organizations/${orgId}`)),
  ]);
}

export const isellSettingsService = {
  resolve,

  /** Whether the agency's plan includes the iSell check (a missing switch counts as on; an unknown plan switches nothing off). */
  async planAllows(orgId: string): Promise<boolean> {
    return planAllowsIsell(await isellSettingsRepository.findPlanFeatures(orgId));
  },

  /**
   * Why staff cannot press "Check iSell now" for this agency, or null when they can. Checked on the panel (so the button
   * says why) and again when the request arrives.
   */
  async requestBlock(orgId: string): Promise<{ code: string; message: string } | null> {
    return (await this.requestState(orgId)).block;
  },

  /** The mode in force and, when "Check iSell now" cannot be pressed, why. */
  async requestState(orgId: string): Promise<{ mode: IsellMode; block: { code: string; message: string } | null }> {
    const [allowed, s] = await Promise.all([this.planAllows(orgId), resolve(orgId)]);
    if (!allowed) return { mode: s.mode, block: { code: ISELL_ERROR_CODES.planDisabled, message: PLAN_DISABLED_MESSAGE } };
    // Checks are read by Travana's own iSell reader. An agency still on a Grok Bot (or nothing) pauses until a login passes Test login.
    if (s.mode !== "reader") {
      if (s.mode === "off" && s.explicit) return { mode: s.mode, block: { code: ISELL_ERROR_CODES.off, message: NO_SETTINGS_MESSAGE } };
      return { mode: s.mode, block: { code: ISELL_ERROR_CODES.loginNeeded, message: LOGIN_NEEDED_MESSAGE } };
    }
    if (!s.row?.usernameEnc || !s.row.passwordEnc) return { mode: s.mode, block: { code: ISELL_ERROR_CODES.loginNeeded, message: LOGIN_NEEDED_MESSAGE } };
    const status = s.row.platformStatus;
    if (status === "paused") return { mode: s.mode, block: { code: ISELL_ERROR_CODES.platformPaused, message: pausedMessage(s.row.pausedReason ?? null) } };
    // "awaiting_confirm" is a legacy status (there is no Super Admin approval step any more): ready as soon as a name was learnt.
    const ready = status === "connected" || (status === "awaiting_confirm" && Boolean(s.row.tradingNameExpected));
    if (!ready) return { mode: s.mode, block: { code: ISELL_ERROR_CODES.loginNeeded, message: LOGIN_NEEDED_MESSAGE } };
    return { mode: s.mode, block: null };
  },

  /**
   * The agency's OWN Grok Bot (an agency token) may only read and write while its mode is byo_grok and its plan has the
   * feature. Otherwise it is refused (tokens are never revoked automatically): 403 with a code saying why.
   */
  async assertOwnGrokAllowed(orgId: string): Promise<void> {
    const [allowed, s] = await Promise.all([this.planAllows(orgId), resolve(orgId)]);
    if (!allowed) throw new AppError(PLAN_DISABLED_MESSAGE, 403, true, ISELL_ERROR_CODES.planDisabled);
    if (s.mode === "platform") throw new AppError("Travana's own Grok Bot reads iSell for this agency, so this token is not in use", 403, true, ISELL_ERROR_CODES.managedByTravana);
    // Travana reads iSell itself for a reader agency: a Grok push is no longer accepted.
    if (s.mode === "reader") throw new AppError("Travana reads iSell for this agency itself, so Grok checks are no longer accepted", 403, true, ISELL_ERROR_CODES.managedByTravana);
    if (s.mode === "off") throw new AppError("iSell checks are switched off for this agency", 403, true, ISELL_ERROR_CODES.off);
  },

  /**
   * Whether the platform bot may store a check for this agency right now (the gate of submit_platform_checks): the agency
   * is on the platform mode, connected and not paused, and its plan has the feature.
   */
  async platformReadiness(orgId: string): Promise<"ready" | "not_platform" | "not_connected" | "paused" | "plan_disabled" | "suspended"> {
    const [allowed, s, org] = await Promise.all([this.planAllows(orgId), resolve(orgId), isellSettingsRepository.findOrgName(orgId)]);
    if (s.mode !== "platform") return "not_platform";
    if (!org || !org.isActive) return "suspended";
    if (!allowed) return "plan_disabled";
    const status = s.row?.platformStatus ?? "not_connected";
    return status === "connected" ? "ready" : status === "paused" ? "paused" : "not_connected";
  },

  /** The owner's read-only card: the mode, and for the platform mode its status. Never a vault label, a secret or a token. */
  async ownerView(scope: Scope, now: Date = new Date()): Promise<OwnerIsellSettingsView> {
    if (!scope.orgId) throw new AppError("Select an organisation first", 403);
    const s = await resolve(scope.orgId);
    if (s.mode !== "platform" && s.mode !== "reader") return { mode: s.mode, explicit: s.explicit, ownGrokSetUp: s.ownGrokSetUp, platform: null };
    const row = s.row;
    const [counts, last] = await Promise.all([
      isellCheckRepository.countReceivedOnDay([scope.orgId], ukDateString(now)),
      isellCheckRepository.latestCheckedAtForOrg(scope.orgId),
    ]);
    return {
      mode: s.mode,
      explicit: s.explicit,
      ownGrokSetUp: s.ownGrokSetUp,
      platform: {
        status: row?.platformStatus ?? "not_connected",
        connectedAt: iso(row?.connectedAt ?? null),
        pausedReason: row?.platformStatus === "paused" ? (row.pausedReason ?? null) : null,
        pausedAt: row?.platformStatus === "paused" ? iso(row.pausedAt) : null,
        dailyCap: row?.dailyCap ?? ISELL_PLATFORM_LIMITS.defaultDailyCap,
        checksToday: counts.get(scope.orgId) ?? 0,
        lastCheckAt: iso(last),
      },
    };
  },

  /** Everything the Super Admin's iSell tab shows for one agency. */
  async adminPanel(orgId: string, now: Date = new Date()): Promise<AdminIsellPanel> {
    await requireOrg(orgId);
    const s = await resolve(orgId);
    const [counts, checkCounts, last, planAllows] = await Promise.all([
      isellCheckRequestRepository.countsForOrg(orgId, ukDateString(now)),
      isellCheckRepository.countReceivedOnDay([orgId], ukDateString(now)),
      isellCheckRepository.latestCheckedAtForOrg(orgId),
      this.planAllows(orgId),
    ]);
    const row = s.row;
    return {
      mode: s.mode,
      explicit: s.explicit,
      platformStatus: row?.platformStatus ?? "not_connected",
      vaultLabel: row?.vaultLabel ?? null,
      pausedReason: row?.platformStatus === "paused" ? (row.pausedReason ?? null) : null,
      pausedAt: row?.platformStatus === "paused" ? iso(row.pausedAt) : null,
      connectedAt: iso(row?.connectedAt ?? null),
      dailyCap: row?.dailyCap ?? ISELL_PLATFORM_LIMITS.defaultDailyCap,
      planAllows,
      ownGrokSetUp: s.ownGrokSetUp,
      jobs: { open: counts.pending, noReply: counts.noReply, checksToday: checkCounts.get(orgId) ?? 0 },
      lastCheckAt: iso(last),
    };
  },

  /** Super Admin chooses who reads iSell for the agency. Audited. */
  async setMode(orgId: string, mode: IsellMode, actor: RequestActor): Promise<AdminIsellPanel> {
    await requireOrg(orgId);
    const current = await resolve(orgId);
    if (current.mode !== mode || !current.explicit) {
      // Leaving the platform mode forgets the connection: coming back later starts from "not connected" with a fresh check
      // that the vault login still works, never from a stale "connected".
      const leaving = (current.mode === "platform" || current.mode === "reader") && mode !== current.mode;
      await isellSettingsRepository.upsert(orgId, {
        mode,
        modeExplicit: true,
        updatedBy: actor.userId,
        ...(leaving ? { platformStatus: "not_connected", pausedReason: null, pausedAt: null, connectedAt: null, connectedBy: null } : {}),
      });
      await recordPlatformAudit(actor, "isell.mode.set", orgId, { from: current.mode, to: mode, ...(leaving ? { connectionReset: true } : {}) });
      activityLogService.record({ orgId, userId: null }, { action: "isell.platform.mode", entityType: "organization", entityId: orgId, summary: "Travana changed how iSell checks are run for this agency", metadata: { mode } });
    }
    return this.adminPanel(orgId);
  },

  /**
   * Super Admin sets the vault entry NAME and/or the daily cap. A name only: there is no field anywhere for an iSell
   * password. Pointing the agency at a different vault entry un-connects it until a Super Admin marks it connected again.
   */
  async update(orgId: string, input: IsellSettingsUpdate, actor: RequestActor): Promise<AdminIsellPanel> {
    await requireOrg(orgId);
    const current = await resolve(orgId);
    const patch: Partial<OrgIsellSettingsRow> = { updatedBy: actor.userId };
    const audit: Record<string, unknown> = {};

    if (input.vaultLabel !== undefined) {
      const label = cleanLabel(input.vaultLabel);
      if (label !== null) {
        if (label.length > ISELL_PLATFORM_LIMITS.vaultLabelMax) throw new AppError(`The vault label can be up to ${ISELL_PLATFORM_LIMITS.vaultLabelMax} characters`, 400);
        const clash = await isellSettingsRepository.findLabelOwnerOtherThan(orgId, label);
        if (clash) throw new AppError("Another agency already uses this vault label", 409);
      }
      if (label !== (current.row?.vaultLabel ?? null)) {
        patch.vaultLabel = label;
        audit.vaultLabel = { from: current.row?.vaultLabel ?? null, to: label };
        if (current.row && current.row.platformStatus !== "not_connected") {
          patch.platformStatus = "not_connected";
          patch.pausedReason = null;
          patch.pausedAt = null;
          patch.connectedAt = null;
          patch.connectedBy = null;
          audit.disconnected = true;
        }
      }
    }
    if (input.dailyCap !== undefined) {
      if (!Number.isInteger(input.dailyCap) || input.dailyCap < 1 || input.dailyCap > ISELL_PLATFORM_LIMITS.maxDailyCap) {
        throw new AppError(`The daily cap must be a whole number from 1 to ${ISELL_PLATFORM_LIMITS.maxDailyCap}`, 400);
      }
      if (input.dailyCap !== (current.row?.dailyCap ?? ISELL_PLATFORM_LIMITS.defaultDailyCap)) {
        patch.dailyCap = input.dailyCap;
        audit.dailyCap = { from: current.row?.dailyCap ?? ISELL_PLATFORM_LIMITS.defaultDailyCap, to: input.dailyCap };
      }
    }
    if (Object.keys(audit).length > 0) {
      try {
        await isellSettingsRepository.upsert(orgId, withInitialMode(current, patch));
      } catch (err) {
        // Two saves racing past the check above: the unique index (on lower(vault_label)) has the last word.
        if (isUniqueViolation(err)) throw new AppError("Another agency already uses this vault label", 409);
        throw err;
      }
      await recordPlatformAudit(actor, "isell.settings.update", orgId, audit);
    }
    return this.adminPanel(orgId);
  },

  /** Super Admin confirms the login is in the vault under the agency's label. Needs the platform mode and a label. */
  async markConnected(orgId: string, actor: RequestActor, now: Date = new Date()): Promise<AdminIsellPanel> {
    await requireOrg(orgId);
    const current = await resolve(orgId);
    if (current.mode !== "platform") throw new AppError("Switch the agency to the Travana platform Grok Bot first", 409);
    if (!current.row?.vaultLabel) throw new AppError("Add the vault label first: the name of this agency's entry in the Grok vault", 409);
    if (current.row.platformStatus !== "connected") {
      await isellSettingsRepository.upsert(orgId, { platformStatus: "connected", pausedReason: null, pausedAt: null, connectedAt: now, connectedBy: actor.userId, updatedBy: actor.userId });
      await recordPlatformAudit(actor, "isell.connect", orgId, { from: current.row.platformStatus });
      activityLogService.record({ orgId, userId: null }, { action: "isell.platform.connected", entityType: "organization", entityId: orgId, summary: "Travana connected iSell for this agency" });
    }
    return this.adminPanel(orgId);
  },

  /**
   * Pauses the agency's checks (its open requests wait; nothing expires) and tells the owners and the Super Admins. Used by
   * a Super Admin and by the platform Grok Bot (report_agency_problem). Pausing twice only updates the reason.
   */
  async pause(orgId: string, reason: IsellPauseReason, source: PauseSource, now: Date = new Date(), extra: Record<string, unknown> = {}): Promise<void> {
    const orgName = await requireOrg(orgId);
    const current = await resolve(orgId);
    if (current.mode !== "platform" && current.mode !== "reader") throw new AppError("This agency is not on a Travana-run iSell reader", 409);
    // A failed first Test login of a reader agency pauses it too (it was never "connected"), so only the other sources need a connection.
    if (source.kind !== "reader" && current.row?.platformStatus === "not_connected") throw new AppError("This agency is not connected yet, so there is nothing to pause", 409);
    const updatedBy = source.kind === "admin" ? source.actor.userId : source.kind === "reader" ? source.userId : null;
    const already = current.row?.platformStatus === "paused" && current.row.pausedReason === reason;
    await isellSettingsRepository.upsert(orgId, { platformStatus: "paused", pausedReason: reason, pausedAt: current.row?.platformStatus === "paused" ? (current.row.pausedAt ?? now) : now, updatedBy });
    if (already) return;
    const metadata = { reason, by: source.kind, ...extra };
    // A Super Admin's audit row carries the person; the bot's carries no person and names its token.
    if (source.kind === "admin") await recordPlatformAudit(source.actor, "isell.pause", orgId, metadata);
    else if (source.kind === "bot") await recordPlatformBotAudit("isell.pause", orgId, { ...metadata, tokenId: source.tokenId });
    activityLogService.record({ orgId, userId: null }, { action: "isell.platform.paused", entityType: "organization", entityId: orgId, summary: pausedMessage(reason), metadata });
    await notifyPaused(orgId, orgName, reason, now);
  },

  /** Super Admin pauses an agency by hand. */
  async pauseByAdmin(orgId: string, reason: IsellPauseReason, actor: RequestActor): Promise<AdminIsellPanel> {
    await this.pause(orgId, reason, { kind: "admin", actor });
    return this.adminPanel(orgId);
  },

  /** Super Admin resumes a paused agency (its waiting requests are picked up again). */
  async resume(orgId: string, actor: RequestActor): Promise<AdminIsellPanel> {
    await requireOrg(orgId);
    const current = await resolve(orgId);
    if (current.row?.platformStatus !== "paused") throw new AppError("This agency is not paused", 409);
    if (current.mode === "reader" && needsNewLogin(current.row)) {
      throw new AppError("iSell refused this login. Save a new iSell login or pass Test login before resuming", 409);
    }
    await isellSettingsRepository.upsert(orgId, { platformStatus: "connected", pausedReason: null, pausedAt: null, updatedBy: actor.userId });
    await recordPlatformAudit(actor, "isell.resume", orgId, { reason: current.row.pausedReason });
    activityLogService.record({ orgId, userId: null }, { action: "isell.platform.resumed", entityType: "organization", entityId: orgId, summary: "Travana resumed iSell checks for this agency" });
    return this.adminPanel(orgId);
  },

  /** The agency that uses this vault entry name, or null. For report_agency_problem sent by label. */
  async findOrgByVaultLabel(vaultLabel: string): Promise<string | null> {
    const row = await isellSettingsRepository.findByVaultLabel(vaultLabel.trim());
    return row?.orgId ?? null;
  },
};
