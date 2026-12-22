import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrgIsellSettingsRow } from "@shared/schema";
import type { IsellClient } from "./isell-reader.client";
import { IsellBlockedRequestError, IsellReaderError, IsellSessionExpiredError } from "./isell-reader.errors";
import { openSecret, sealSecret } from "./isell-reader.secret";
import { SESSION_TTL_MS, withReaderSession, type ReaderSessionDeps } from "./isell-reader.session";

process.env.EMAIL_ENCRYPTION_KEY = "unit-test-secret";

const NOW = new Date("2026-12-21T12:00:00Z");

function row(patch: Partial<OrgIsellSettingsRow> = {}): OrgIsellSettingsRow {
  return { usernameEnc: sealSecret("agency.user"), passwordEnc: sealSecret("pw"), credentialsSetAt: new Date("2026-12-01T00:00:00Z"), sessionEnc: null, sessionExpiresAt: null, ...patch } as OrgIsellSettingsRow;
}

function fakeClient(cookies: Record<string, string> = {}, login = vi.fn().mockResolvedValue({ tradingName: "Test Travel Deals" })): IsellClient {
  return { login, exportCookies: () => cookies } as unknown as IsellClient;
}

describe("secrets", () => {
  it("round-trips with the v1: prefix and refuses another format", () => {
    const sealed = sealSecret("p@ss word");
    expect(sealed.startsWith("v1:")).toBe(true);
    expect(sealed).not.toContain("p@ss");
    expect(openSecret(sealed)).toBe("p@ss word");
    expect(() => openSecret("plain")).toThrow(IsellReaderError);
    expect(() => openSecret("v1:aa:bb:cc")).toThrow(IsellReaderError);
  });
});

describe("withReaderSession", () => {
  const upsert = vi.fn();
  const NOW_SET = new Date("2026-12-01T00:00:00Z");
  let current: OrgIsellSettingsRow | null;
  let created: IsellClient[];
  let makeClient: (cookies?: Record<string, string>) => IsellClient;
  const deps = (): ReaderSessionDeps => ({ repo: { findByOrg: async () => current, updateSessionIfUnchanged: upsert }, now: () => NOW, createClient: (c) => makeClient(c) });

  beforeEach(() => {
    upsert.mockReset().mockResolvedValue(undefined);
    created = [];
    current = row();
    makeClient = (cookies) => {
      const c = fakeClient(cookies ?? { sid: "new" });
      created.push(c);
      return c;
    };
  });

  it("without a saved login: no_credentials", async () => {
    current = row({ usernameEnc: null });
    await expect(withReaderSession("org", async () => 1, deps())).rejects.toMatchObject({ code: "no_credentials" });
    current = null;
    await expect(withReaderSession("org", async () => 1, deps())).rejects.toMatchObject({ code: "no_credentials" });
  });

  it("logs in, saves the session ENCRYPTED, then runs", async () => {
    const out = await withReaderSession("org", async () => "done", deps());
    expect(out).toBe("done");
    expect(created).toHaveLength(1);
    const saved = upsert.mock.calls[0][2];
    expect(saved.sessionEnc.startsWith("v1:")).toBe(true);
    expect(saved.sessionEnc).not.toContain("sid");
    expect(JSON.parse(openSecret(saved.sessionEnc))).toEqual({ sid: "new" });
    expect(saved.sessionExpiresAt).toEqual(new Date(NOW.getTime() + SESSION_TTL_MS));
    expect(saved.lastLoginOkAt).toEqual(NOW);
  });

  it("reuses a live saved session without logging in", async () => {
    current = row({ sessionEnc: sealSecret(JSON.stringify({ sid: "saved" })), sessionExpiresAt: new Date(NOW.getTime() + 60_000) });
    const seen: Record<string, string>[] = [];
    makeClient = (cookies) => {
      seen.push(cookies ?? {});
      return fakeClient(cookies);
    };
    await withReaderSession("org", async () => "ok", deps());
    expect(seen).toEqual([{ sid: "saved" }]);
    expect(created).toHaveLength(0);
    expect(upsert.mock.calls[0][2].lastLoginOkAt).toBeUndefined();
  });

  it("logs in again when the saved session has timed out", async () => {
    current = row({ sessionEnc: sealSecret(JSON.stringify({ sid: "old" })), sessionExpiresAt: new Date(NOW.getTime() - 1) });
    await withReaderSession("org", async () => "ok", deps());
    expect(created).toHaveLength(1);
    expect(created[0].login).toHaveBeenCalledOnce();
  });

  it("marks a failure while reading the page as a PAGE one, and a blocked request as a changed site", async () => {
    await expect(withReaderSession("org", async () => { throw new IsellReaderError("site_changed", "missing label"); }, deps())).rejects.toMatchObject({ code: "site_changed", phase: "page" });
    await expect(withReaderSession("org", async () => { throw new IsellBlockedRequestError("GET", "other host"); }, deps())).rejects.toMatchObject({ code: "site_changed", phase: "page" });
  });

  it("a failure of the login itself is not a page one", async () => {
    makeClient = () => fakeClient({}, vi.fn().mockRejectedValue(new IsellReaderError("site_changed", "login form")));
    await expect(withReaderSession("org", async () => 1, deps())).rejects.toMatchObject({ code: "site_changed", phase: null });
  });

  it("when iSell ends the session mid-way it logs in ONCE more and runs again", async () => {
    current = row({ sessionEnc: sealSecret(JSON.stringify({ sid: "saved" })), sessionExpiresAt: new Date(NOW.getTime() + 60_000) });
    const fn = vi.fn().mockRejectedValueOnce(new IsellSessionExpiredError()).mockResolvedValueOnce("second");
    const out = await withReaderSession("org", fn, deps());
    expect(out).toBe("second");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(upsert.mock.calls[0]).toEqual(["org", NOW_SET, { sessionEnc: null, sessionExpiresAt: null }]);
  });

  it("does not loop: expired again straight after a fresh login is site_changed", async () => {
    const fn = vi.fn().mockRejectedValue(new IsellSessionExpiredError());
    await expect(withReaderSession("org", fn, deps())).rejects.toMatchObject({ code: "site_changed" });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("passes a login failure through as the typed error", async () => {
    makeClient = () => fakeClient({}, vi.fn().mockRejectedValue(new IsellReaderError("bad_login")));
    await expect(withReaderSession("org", async () => 1, deps())).rejects.toMatchObject({ code: "bad_login" });
  });

  it("an unreadable saved session falls back to a login", async () => {
    current = row({ sessionEnc: "v1:garbage", sessionExpiresAt: new Date(NOW.getTime() + 60_000) });
    await withReaderSession("org", async () => 1, deps());
    expect(created).toHaveLength(1);
  });

  it("saves the session only against the login it was made with (credentials_set_at), so a replaced login's session is dropped by the repository", async () => {
    await withReaderSession("org", async () => 1, deps());
    expect(upsert.mock.calls[0][0]).toBe("org");
    expect(upsert.mock.calls[0][1]).toEqual(NOW_SET);
  });

  it("a saved login that cannot be decrypted is credentials_unreadable", async () => {
    current = row({ usernameEnc: "v1:garbage" });
    await expect(withReaderSession("org", async () => 1, deps())).rejects.toMatchObject({ code: "credentials_unreadable" });
  });
});
