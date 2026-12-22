import type { OrgIsellSettingsRow } from "@shared/schema";
import { isellSettingsRepository } from "../isell-settings/isell-settings.repository";
import { IsellClient } from "./isell-reader.client";
import { IsellBlockedRequestError, IsellReaderError, IsellSessionExpiredError } from "./isell-reader.errors";
import { openSecret, sealSecret } from "./isell-reader.secret";

/** How long a saved iSell session is reused before the reader logs in again (iSell may end it sooner: that is handled too). */
export const SESSION_TTL_MS = 20 * 60_000;

export interface ReaderSessionDeps {
  repo: {
    findByOrg: (orgId: string) => Promise<OrgIsellSettingsRow | null>;
    updateSessionIfUnchanged: (orgId: string, credentialsSetAt: Date | null, patch: { sessionEnc: string | null; sessionExpiresAt: Date | null; lastLoginOkAt?: Date }) => Promise<boolean>;
  };
  now: () => Date;
  createClient: (cookies?: Record<string, string>) => IsellClient;
}

const defaultDeps: ReaderSessionDeps = {
  repo: isellSettingsRepository,
  now: () => new Date(),
  createClient: (cookies) => new IsellClient({ cookies }),
};

function readCookies(stored: string): Record<string, string> | null {
  try {
    const parsed: unknown = JSON.parse(openSecret(stored));
    if (typeof parsed !== "object" || parsed === null) return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) if (typeof v === "string") out[k] = v;
    return out;
  } catch {
    return null;
  }
}

/** Runs the page-reading step and marks its typed failures as "page" ones; a blocked request is a changed site, never retried. */
async function runPage<T>(client: IsellClient, fn: (client: IsellClient) => Promise<T>): Promise<T> {
  try {
    return await fn(client);
  } catch (err) {
    if (err instanceof IsellBlockedRequestError) {
      const typed = new IsellReaderError("site_changed", "request outside the allowlist");
      typed.phase = "page";
      throw typed;
    }
    if (err instanceof IsellReaderError) err.phase = "page";
    throw err;
  }
}

/**
 * Runs `fn` with a logged-in iSell client for the agency. Reuses the agency's encrypted saved session; when iSell says the session
 * is gone it logs in ONCE more and runs `fn` again. Any other failure is thrown as it is (typed IsellReaderError).
 */
export async function withReaderSession<T>(orgId: string, fn: (client: IsellClient) => Promise<T>, deps: ReaderSessionDeps = defaultDeps): Promise<T> {
  const row = await deps.repo.findByOrg(orgId);
  if (!row?.usernameEnc || !row.passwordEnc) throw new IsellReaderError("no_credentials");

  const saveSession = async (client: IsellClient, loggedInNow: boolean): Promise<void> => {
    const now = deps.now();
    // Conditional on the login being unchanged: a session made with a replaced login is never saved.
    await deps.repo.updateSessionIfUnchanged(orgId, row.credentialsSetAt, {
      sessionEnc: sealSecret(JSON.stringify(client.exportCookies())),
      sessionExpiresAt: loggedInNow ? new Date(now.getTime() + SESSION_TTL_MS) : (row.sessionExpiresAt ?? new Date(now.getTime() + SESSION_TTL_MS)),
      ...(loggedInNow ? { lastLoginOkAt: now } : {}),
    });
  };

  const stored = row.sessionEnc && row.sessionExpiresAt && row.sessionExpiresAt > deps.now() ? readCookies(row.sessionEnc) : null;
  if (stored) {
    const client = deps.createClient(stored);
    try {
      const result = await runPage(client, fn);
      await saveSession(client, false);
      return result;
    } catch (err) {
      if (!(err instanceof IsellSessionExpiredError)) throw err;
      await deps.repo.updateSessionIfUnchanged(orgId, row.credentialsSetAt, { sessionEnc: null, sessionExpiresAt: null });
    }
  }

  const client = deps.createClient();
  await client.login(openSecret(row.usernameEnc), openSecret(row.passwordEnc));
  await saveSession(client, true);
  try {
    return await runPage(client, fn);
  } catch (err) {
    // Sent back to the login page straight after a fresh login: something is off, so fail closed instead of looping.
    if (err instanceof IsellSessionExpiredError) throw new IsellReaderError("site_changed", "session rejected right after login");
    throw err;
  }
}
