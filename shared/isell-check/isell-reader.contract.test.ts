import { describe, expect, it } from "vitest";
import { ISELL_PAUSE_REASONS, pausedMessage } from "./isell-settings.contract";
import { ISELL_READER_ERROR_ACTIONS, ISELL_READER_ERROR_CODES, pauseReasonForReaderError } from "./isell-reader.contract";

describe("reader error taxonomy", () => {
  it("every code has an action", () => {
    for (const code of ISELL_READER_ERROR_CODES) expect(ISELL_READER_ERROR_ACTIONS[code]).toBeDefined();
  });
  it("login, layout and agency problems pause; job problems fail the job; network problems retry; rate limits back off", () => {
    for (const c of ["bad_login", "needs_mfa", "captcha", "locked", "site_changed", "wrong_agency"] as const) expect(ISELL_READER_ERROR_ACTIONS[c]).toBe("pause");
    for (const c of ["not_found", "wrong_booking", "ambiguous_search", "no_access"] as const) expect(ISELL_READER_ERROR_ACTIONS[c]).toBe("fail_job");
    for (const c of ["network", "timeout", "http_5xx"] as const) expect(ISELL_READER_ERROR_ACTIONS[c]).toBe("retry");
    expect(ISELL_READER_ERROR_ACTIONS.rate_limited).toBe("back_off");
  });
  it("only pausing errors map to a pause reason, and every reason has a message", () => {
    for (const code of ISELL_READER_ERROR_CODES) {
      const reason = pauseReasonForReaderError(code);
      if (reason) expect(ISELL_PAUSE_REASONS).toContain(reason);
      // no_credentials pauses the connection without being a login problem: it has no pause reason of its own.
      else expect(["not_found", "wrong_booking", "ambiguous_search", "no_access", "network", "timeout", "http_5xx", "rate_limited", "no_credentials", "awaiting_confirmation"]).toContain(code);
    }
    for (const reason of ISELL_PAUSE_REASONS) expect(pausedMessage(reason)).not.toBe("iSell paused — contact support");
  });
});
