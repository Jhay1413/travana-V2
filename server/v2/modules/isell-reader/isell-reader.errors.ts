import type { IsellReaderErrorCode } from "@shared/isell-check/isell-reader.contract";

/**
 * A typed failure of the iSell reader. `detail` is a short label of WHAT was wrong (e.g. "missing label: Balance Due"); it never
 * holds page HTML, a cookie, a username or a password.
 */
export class IsellReaderError extends Error {
  /**
   * Where it happened when known: "login" (signing in) or "page" (reading a booking after a good login). Set by the session layer.
   * A page that looks different after a good login is that booking's problem; at login it is the whole site's.
   */
  public phase: "login" | "page" | null = null;

  constructor(
    public readonly code: IsellReaderErrorCode,
    public readonly detail: string | null = null,
  ) {
    super(detail ? `iSell reader: ${code} (${detail})` : `iSell reader: ${code}`);
    this.name = "IsellReaderError";
    Object.setPrototypeOf(this, IsellReaderError.prototype);
  }
}

export function isReaderError(err: unknown): err is IsellReaderError {
  return err instanceof IsellReaderError;
}

/** The logged-in session is gone (iSell sent us to the login page). The session layer logs in once more. */
export class IsellSessionExpiredError extends Error {
  constructor() {
    super("iSell session expired");
    this.name = "IsellSessionExpiredError";
    Object.setPrototypeOf(this, IsellSessionExpiredError.prototype);
  }
}

/** A request the allowlist refused. A bug (or a hostile redirect), never something to retry. */
export class IsellBlockedRequestError extends Error {
  /** `target` is a safe description (scheme, same-host yes/no, path, query KEY names): never a value or another host's name. */
  constructor(method: string, target: string) {
    super(`iSell reader refused ${method} ${target}`);
    this.name = "IsellBlockedRequestError";
    Object.setPrototypeOf(this, IsellBlockedRequestError.prototype);
  }
}
