import type { OrgIsellSettingsRow } from "@shared/schema";
import { ISELL_READER_LIMITS, pauseReasonForReaderError, type IsellReaderErrorCode } from "@shared/isell-check/isell-reader.contract";
import type { IsellCredentialsView, IsellTestLoginResult } from "@shared/isell-check/isell-settings.contract";
import { AppError } from "../../utils/error-handler";
import type { RequestActor } from "../../utils/request-actor";
import { activityLogService } from "../activity-log/activity-log.service";
import { recordPlatformAudit } from "../platform-admin/platform-admin-audit.service";
import { IsellClient } from "../isell-reader/isell-reader.client";
import { IsellReaderError } from "../isell-reader/isell-reader.errors";
import { SESSION_TTL_MS } from "../isell-reader/isell-reader.session";
import { openSecret, sealSecret } from "../isell-reader/isell-reader.secret";
import { isellSettingsRepository } from "./isell-settings.repository";
import { isellSettingsService } from "./isell-settings.service";

// The agency's own iSell login (reader mode). WRITE-ONLY: no method here returns the username or the password, only a masked hint
// of the username and the state of the connection. Audit rows and activity entries never carry either.

/** Who is acting: the agency's owner (inside their own agency) or a Super Admin (for any agency). */
export type CredentialsCaller = { kind: "owner" | "platform"; actor: RequestActor };

export interface CredentialsDeps {
  now: () => Date;
  createClient: () => IsellClient;
}
const defaultDeps: CredentialsDeps = { now: () => new Date(), createClient: () => new IsellClient() };

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** "jsmith" -> "js***h" (the agency can recognise its own login without the name being shown). */
export function maskUsername(username: string): string {
  const u = username.trim();
  if (u.length <= 3) return `${u.slice(0, 1)}***`;
  return `${u.slice(0, 2)}***${u.slice(-1)}`;
}

async function requireOrg(orgId: string): Promise<void> {
  if (!(await isellSettingsRepository.findOrgName(orgId))) throw new AppError("Organization not found", 404);
}

/** Pauses of these reasons are the owner's to fix (a new login), so a passing Test login clears them. The others wait for a Super Admin. */
const OWNER_FIXABLE_PAUSES: readonly string[] = ["bad_login", "locked", "wrong_agency"];
/** Modes a passing Test login may switch to the reader (a Super Admin's explicit "off" is never overridden). */
const SWITCHABLE_MODES: readonly string[] = ["byo_grok", "platform", "reader"];

/** An UNCONFIRMED learnt trading name belongs to the login that was seen: a new or removed login forgets it. */
function forgetUnconfirmedName(row: OrgIsellSettingsRow | null): Partial<OrgIsellSettingsRow> {
  return row?.tradingNameExpected && !row.tradingNameConfirmedAt ? { tradingNameExpected: null, tradingNameConfirmedBy: null } : {};
}

async function toView(row: OrgIsellSettingsRow | null): Promise<IsellCredentialsView> {
  const status = row?.platformStatus ?? "not_connected";
  return {
    hasCredentials: Boolean(row?.usernameEnc && row.passwordEnc),
    usernameHint: row?.usernameEnc ? (row.usernameHint ?? null) : null,
    setAt: iso(row?.credentialsSetAt ?? null),
    setBy: row?.credentialsSetBy ? await isellSettingsRepository.findUserName(row.credentialsSetBy) : null,
    status,
    pausedReason: status === "paused" ? (row?.pausedReason ?? null) : null,
    tradingNameSeen: row?.tradingNameSeen ?? null,
    tradingNameExpected: row?.tradingNameExpected ?? null,
    tradingNameConfirmedAt: iso(row?.tradingNameConfirmedAt ?? null),
    tradingNameConfirmedBy: row?.tradingNameConfirmedBy ? await isellSettingsRepository.findUserName(row.tradingNameConfirmedBy) : null,
  };
}

/** Audit for every action: the activity log of the agency, plus the Super Admin audit when a Super Admin acted. No secrets. */
async function audit(
  caller: CredentialsCaller,
  orgId: string,
  action: "isell.login.set" | "isell.login.removed" | "isell.login.tested" | "isell.trading_name.confirmed" | "isell.trading_name.reset",
  summary: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  activityLogService.record(
    { orgId, userId: caller.actor.userId, impersonating: caller.actor.impersonating, ipAddress: caller.actor.ipAddress, userAgent: caller.actor.userAgent },
    { action, entityType: "organization", entityId: orgId, summary, metadata },
  );
  if (caller.kind === "platform") await recordPlatformAudit(caller.actor, action, orgId, metadata);
}

export const isellCredentialsService = {
  async view(orgId: string): Promise<IsellCredentialsView> {
    await requireOrg(orgId);
    return toView(await isellSettingsRepository.findByOrg(orgId));
  },

  /** Saves (or replaces) the agency's iSell login. It does not switch the mode: a passing Test login does. */
  async save(orgId: string, input: { username: string; password: string }, caller: CredentialsCaller, deps: CredentialsDeps = defaultDeps): Promise<IsellCredentialsView> {
    await requireOrg(orgId);
    const username = input.username.trim();
    if (username === "" || input.password === "") throw new AppError("Enter the iSell username and password", 400);
    if (username.length > ISELL_READER_LIMITS.usernameMax || input.password.length > ISELL_READER_LIMITS.passwordMax) throw new AppError("The iSell login is too long", 400);

    const current = await isellSettingsService.resolve(orgId);
    const now = deps.now();
    const row = await isellSettingsRepository.upsert(orgId, {
      ...(current.row ? {} : { mode: current.mode }),
      usernameEnc: sealSecret(username),
      passwordEnc: sealSecret(input.password),
      usernameHint: maskUsername(username),
      credentialsSetAt: now,
      credentialsSetBy: caller.actor.userId,
      // A new login starts clean: no old session, no old error, and the trading name must be seen again.
      sessionEnc: null,
      sessionExpiresAt: null,
      lastErrorCode: null,
      lastErrorAt: null,
      tradingNameSeen: null,
      ...forgetUnconfirmedName(current.row),
      // The reader was waiting on a name that is now forgotten: it must pass Test login again.
      ...(current.row?.mode === "reader" && current.row.platformStatus === "awaiting_confirm" ? { platformStatus: "not_connected" as const } : {}),
      updatedBy: caller.actor.userId,
    });
    await audit(caller, orgId, "isell.login.set", "An iSell login was saved for this agency", { replaced: Boolean(current.row?.usernameEnc) });
    return toView(row);
  },

  /** Removes the login and the saved session. A reader agency goes back to "not connected". */
  async remove(orgId: string, caller: CredentialsCaller): Promise<IsellCredentialsView> {
    await requireOrg(orgId);
    const current = await isellSettingsService.resolve(orgId);
    if (!current.row?.usernameEnc) return toView(current.row);
    const reader = current.mode === "reader";
    const row = await isellSettingsRepository.upsert(orgId, {
      usernameEnc: null,
      passwordEnc: null,
      usernameHint: null,
      credentialsSetAt: null,
      credentialsSetBy: null,
      sessionEnc: null,
      sessionExpiresAt: null,
      lastLoginOkAt: null,
      lastErrorCode: null,
      lastErrorAt: null,
      tradingNameSeen: null,
      ...forgetUnconfirmedName(current.row),
      updatedBy: caller.actor.userId,
      ...(reader ? { platformStatus: "not_connected" as const, pausedReason: null, pausedAt: null, connectedAt: null, connectedBy: null } : {}),
    });
    await audit(caller, orgId, "isell.login.removed", "The iSell login of this agency was removed", {});
    return toView(row);
  },

  /**
   * Logs in to iSell with the saved login (nothing else is read). On success: saves the session, learns the trading name, and
   * switches the agency to the reader mode as connected. On failure a reader agency is paused with the error code; an agency
   * that is not on the reader yet keeps working as it is.
   */
  async testLogin(orgId: string, caller: CredentialsCaller, deps: CredentialsDeps = defaultDeps): Promise<IsellTestLoginResult> {
    await requireOrg(orgId);
    const current = await isellSettingsService.resolve(orgId);
    const row = current.row;
    if (!row?.usernameEnc || !row.passwordEnc) throw new AppError("Save an iSell login first", 409);
    const now = deps.now();

    const fail = async (code: IsellReaderErrorCode): Promise<IsellTestLoginResult> => {
      await isellSettingsRepository.upsert(orgId, { sessionEnc: null, sessionExpiresAt: null, lastErrorCode: code, lastErrorAt: now, updatedBy: caller.actor.userId });
      const reason = pauseReasonForReaderError(code);
      if (reason && current.mode === "reader") await isellSettingsService.pause(orgId, reason, { kind: "reader", userId: caller.actor.userId }, now, { errorCode: code });
      await audit(caller, orgId, "isell.login.tested", "iSell login test failed", { ok: false, errorCode: code });
      return { ...(await toView(await isellSettingsRepository.findByOrg(orgId))), ok: false, errorCode: code };
    };

    const client = deps.createClient();
    let tradingName: string | null;
    try {
      // A login that cannot be decrypted comes back as credentials_unreadable (a normal failure), never a 500.
      ({ tradingName } = await client.login(openSecret(row.usernameEnc), openSecret(row.passwordEnc)));
    } catch (err) {
      if (err instanceof IsellReaderError) return fail(err.code);
      throw err;
    }
    if (!tradingName) return fail("site_changed");
    // A different name than the remembered one is accepted (the owner is deliberately testing) only when the LOGIN itself was changed
    // since the name was last confirmed; the same login now showing another agency is refused as wrong_agency. A name that was never
    // confirmed (legacy rows) has nothing to protect.
    const nameDiffers = Boolean(row.tradingNameExpected) && !sameName(row.tradingNameExpected ?? "", tradingName);
    const loginChangedSince = !row.tradingNameConfirmedAt || (row.credentialsSetAt !== null && row.credentialsSetAt > row.tradingNameConfirmedAt);
    if (nameDiffers && !loginChangedSince) return fail("wrong_agency");
    // A passing Test login IS the confirmation (no Super Admin approval): remembered name = the name iSell shows, confirmed now.
    const alreadyConfirmed = Boolean(row.tradingNameConfirmedAt) && !nameDiffers;
    // Only an agency that is on (or was left on) a Travana/Grok mode, whose plan has the feature, and that no Super Admin switched
    // off, moves to the reader. Otherwise the login is just verified.
    const allowed = await isellSettingsService.planAllows(orgId);
    const eligible = allowed && (!row.modeExplicit || SWITCHABLE_MODES.includes(current.mode));
    const switching = eligible && current.mode !== "reader";
    const stayPaused = eligible && current.mode === "reader" && row.platformStatus === "paused" && !OWNER_FIXABLE_PAUSES.includes(row.pausedReason ?? "");

    const updated = await isellSettingsRepository.upsert(orgId, {
      lastLoginOkAt: now,
      lastErrorCode: null,
      lastErrorAt: null,
      tradingNameSeen: tradingName,
      tradingNameExpected: tradingName,
      ...(alreadyConfirmed ? {} : { tradingNameConfirmedAt: now, tradingNameConfirmedBy: caller.actor.userId }),
      ...(eligible && !stayPaused
        ? {
            mode: "reader" as const,
            platformStatus: "connected" as const,
            pausedReason: null,
            pausedAt: null,
            connectedAt: row.platformStatus === "connected" && current.mode === "reader" ? (row.connectedAt ?? now) : now,
            connectedBy: caller.actor.userId,
          }
        : eligible
          ? { mode: "reader" as const }
          : {}),
      updatedBy: caller.actor.userId,
    });
    // The session is saved only while the login is still the one tested (a replaced login's session is never kept).
    await isellSettingsRepository.updateSessionIfUnchanged(orgId, row.credentialsSetAt, {
      sessionEnc: sealSecret(JSON.stringify(client.exportCookies())),
      sessionExpiresAt: new Date(now.getTime() + SESSION_TTL_MS),
      lastLoginOkAt: now,
    });
    await audit(caller, orgId, "isell.login.tested", "iSell login test passed", {
      ok: true,
      switchedToReader: switching,
      previousMode: current.mode,
      nameChanged: nameDiffers,
      stillPaused: stayPaused,
    });
    return { ...(await toView(updated)), ok: true, errorCode: null };
  },

  /** LEGACY: confirms a name left unconfirmed from before a passing Test login confirmed it by itself (kept for the API; no button uses it). */
  async confirmTradingName(orgId: string, caller: CredentialsCaller, deps: CredentialsDeps = defaultDeps): Promise<IsellCredentialsView> {
    await requireOrg(orgId);
    const row = await isellSettingsRepository.findByOrg(orgId);
    if (!row?.tradingNameExpected) throw new AppError("Run Test login first: Travana has not seen this agency's iSell trading name yet", 409);
    if (row.tradingNameConfirmedAt) return toView(row);
    const now = deps.now();
    const releases = row.mode === "reader" && row.platformStatus === "awaiting_confirm";
    const updated = await isellSettingsRepository.upsert(orgId, {
      tradingNameConfirmedAt: now,
      tradingNameConfirmedBy: caller.actor.userId,
      // The agency was waiting for exactly this: it is connected now.
      ...(releases ? { platformStatus: "connected" as const, pausedReason: null, pausedAt: null, connectedAt: now, connectedBy: caller.actor.userId } : {}),
      updatedBy: caller.actor.userId,
    });
    await audit(caller, orgId, "isell.trading_name.confirmed", "The iSell trading name of this agency was confirmed", { tradingName: row.tradingNameExpected, connected: releases });
    return toView(updated);
  },

  /** Super Admin forgets the learnt trading name and its confirmation (it was wrong, or the agency changed). A reader agency must pass Test login again. */
  async resetTradingName(orgId: string, caller: CredentialsCaller): Promise<IsellCredentialsView> {
    await requireOrg(orgId);
    if (caller.kind !== "platform") throw new AppError("Only a Super Admin can reset the iSell trading name", 403);
    const row = await isellSettingsRepository.findByOrg(orgId);
    if (!row?.tradingNameExpected && !row?.tradingNameSeen) return toView(row);
    const waiting = row.mode === "reader" && (row.platformStatus === "connected" || row.platformStatus === "awaiting_confirm");
    const updated = await isellSettingsRepository.upsert(orgId, {
      tradingNameExpected: null,
      tradingNameSeen: null,
      tradingNameConfirmedAt: null,
      tradingNameConfirmedBy: null,
      ...(waiting ? { platformStatus: "not_connected" as const, connectedAt: null, connectedBy: null } : {}),
      updatedBy: caller.actor.userId,
    });
    await audit(caller, orgId, "isell.trading_name.reset", "The iSell trading name of this agency was reset", { hadConfirmed: Boolean(row.tradingNameConfirmedAt) });
    return toView(updated);
  },
};
