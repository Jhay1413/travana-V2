import { beforeEach, describe, expect, it, vi } from "vitest";
import { IsellBlockedRequestError, IsellReaderError } from "../isell-reader/isell-reader.errors";

vi.mock("../isell-settings/isell-settings.repository", () => ({ isellSettingsRepository: { upsert: vi.fn() } }));
vi.mock("../isell-settings/isell-settings.service", () => ({ isellSettingsService: { pause: vi.fn() } }));

import { applyReaderErrorAction, backoffRemainingMs, IMPORT_RATE_LIMIT_BACKOFF_MS, resetReaderGuard } from "./isell-import.reader-guard";

const NOW = new Date("2026-12-21T12:00:00Z");
const pause = vi.fn();
const noteError = vi.fn();
const deps = { pause, noteError };

beforeEach(() => {
  pause.mockReset();
  noteError.mockReset();
  resetReaderGuard();
});

describe("reader error actions (the worker's rules)", () => {
  it.each([
    ["bad_login", "bad_login"],
    ["locked", "locked"],
    ["captcha", "captcha"],
    ["needs_mfa", "needs_mfa"],
    ["wrong_agency", "wrong_agency"],
    ["credentials_unreadable", "bad_login"],
    ["site_changed", "site_changed"],
  ] as const)("%s pauses with reason %s", async (code, reason) => {
    await applyReaderErrorAction("org-1", new IsellReaderError(code), NOW, deps);
    expect(pause).toHaveBeenCalledWith("org-1", reason);
    expect(noteError).toHaveBeenCalledWith("org-1", code, NOW);
  });

  it("a changed page after login (page phase) or a blocked request fails only that booking", async () => {
    const err = new IsellReaderError("site_changed");
    err.phase = "page";
    await applyReaderErrorAction("org-1", err, NOW, deps);
    await applyReaderErrorAction("org-1", new IsellBlockedRequestError("GET", "x"), NOW, deps);
    expect(pause).not.toHaveBeenCalled();
  });

  it("no_credentials is noted but pauses nothing (it has no pause reason)", async () => {
    await applyReaderErrorAction("org-1", new IsellReaderError("no_credentials"), NOW, deps);
    expect(noteError).toHaveBeenCalled();
    expect(pause).not.toHaveBeenCalled();
  });

  it("rate_limited backs the agency off for 10 minutes, and only that agency", async () => {
    await applyReaderErrorAction("org-1", new IsellReaderError("rate_limited"), NOW, deps);
    expect(backoffRemainingMs("org-1", NOW)).toBe(IMPORT_RATE_LIMIT_BACKOFF_MS);
    expect(backoffRemainingMs("org-1", new Date(NOW.getTime() + 5 * 60_000))).toBe(5 * 60_000);
    expect(backoffRemainingMs("org-1", new Date(NOW.getTime() + 10 * 60_000))).toBe(0);
    expect(backoffRemainingMs("org-2", NOW)).toBe(0);
  });

  it("network problems and unknown errors do nothing", async () => {
    for (const err of [new IsellReaderError("timeout"), new IsellReaderError("network"), new IsellReaderError("not_found"), new Error("x")]) await applyReaderErrorAction("org-1", err, NOW, deps);
    expect(pause).not.toHaveBeenCalled();
    expect(noteError).not.toHaveBeenCalled();
  });

  it("never throws, even when pausing fails", async () => {
    pause.mockRejectedValue(new Error("db"));
    await expect(applyReaderErrorAction("org-1", new IsellReaderError("locked"), NOW, deps)).resolves.toBeUndefined();
  });
});
