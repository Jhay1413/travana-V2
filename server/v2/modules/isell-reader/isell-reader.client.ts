import { ISELL_READER_LIMITS } from "@shared/isell-check/isell-reader.contract";
import { DEFAULT_ISELL_BASE_URL, getIsellReaderConfig, isLoopbackHost, type IsellReaderConfig } from "./isell-reader.config";
import { IsellBlockedRequestError, IsellReaderError, IsellSessionExpiredError } from "./isell-reader.errors";
import { detectState, parseFooterTradingName, parseLoginPage, type IsellPageState } from "./isell-reader.parser";

// The only code that talks to iSell. Fetch + a per-client cookie jar, manual redirects, a 20 s timeout per request, and ONE
// function (assertAllowed) that every request passes through. Nothing is ever fetched because a page said so: links and forms
// found in HTML are never followed (the login form's action is read, but only its path is compared to the allowlisted login path).

const LOGIN_PATH = "/extranet/login.pl";
const LANDING_PATHS: readonly string[] = ["/extranet/", "/extranet/index.pl"];
const SEARCH_PATH = "/backoffice/boportfolios.pl";
const FINANCIAL_PATH = "/backoffice/bofinancial.pl";
// iSell's read-only "Access Blocked" notice (a redirect target when the login may not open something). No query allowed.
const BLOCKED_PATH = "/backoffice/boblocked.pl";
const MAX_REDIRECTS = 5;
const SEARCH_KEYS = new Set(["reference", "from", "action", "submit"]);
// The read-only overview of one booking (what the browser opens for "Edit Booking"): exactly action=edit + a numeric id, and
// the browser's own shownote=1. Nothing else is ever asked for on this path next to action=edit.
const OVERVIEW_KEYS = new Set(["action", "id", "shownote"]);
// iSell sends the login page back with a message in the query ("?error=..."): the page is read as a login state, never trusted
// for anything else. `action` is NOT here: login.pl?action=logout must never be requested.
const LOGIN_MESSAGE_KEYS = new Set(["error", "err", "msg", "message", "reason", "expired", "timeout", "from"]);
// Seen live (21 Dec 2026): a successful login POST answers 302 → login.pl?action=…&clientcode=…&wherewewere=…, which then
// forwards to the landing page. login.pl can only log in or out, so that hop is allowed with these keys while its `action` is a
// short word that is not a log-out (or anything else destructive). The redirect after it is checked again on its own.
const LOGIN_HANDOFF_KEYS = new Set(["action", "clientcode", "wherewewere"]);
const LOGIN_HANDOFF_ACTION = /^[A-Za-z_]{1,30}$/;
const UNSAFE_LOGIN_ACTION = /(logout|logoff|signout|delete|remove|cancel|reset|password|update|save)/i;

/** The post-login hand-off on login.pl (see LOGIN_HANDOFF_KEYS). */
function isLoginHandoff(url: URL, keys: string[]): boolean {
  if (!keys.includes("action") || !keys.every((k) => LOGIN_HANDOFF_KEYS.has(k))) return false;
  const action = url.searchParams.get("action") ?? "";
  return LOGIN_HANDOFF_ACTION.test(action) && !UNSAFE_LOGIN_ACTION.test(action);
}

export type IsellMethod = "GET" | "POST";

/** One request or redirect hop, for the opt-in debug hook. Never carries values, cookies, bodies or another host's name. */
export interface IsellHop {
  method: IsellMethod;
  /** The HTTP status of the answer; null for a hop that was refused before it was sent. */
  status: number | null;
  path: string;
  queryKeys: string[];
  sameHost: boolean;
  scheme: string;
}

const safeKey = (k: string): string => k.replace(/[^\w.-]/g, "?").slice(0, 30);

function hopOf(method: IsellMethod, status: number | null, url: URL, base: URL): IsellHop {
  return {
    method,
    status,
    path: url.pathname,
    queryKeys: Array.from(new Set(Array.from(url.searchParams.keys()).map(safeKey))),
    sameHost: url.host === base.host,
    scheme: url.protocol.replace(":", ""),
  };
}

/** "https same-host /extranet/login.pl ?keys=error,from": enough to see where a hop went, nothing sensitive. */
function describeTarget(url: URL, base: URL): string {
  const h = hopOf("GET", null, url, base);
  return `${h.scheme} ${h.sameHost ? "same-host" : "other-host"} ${h.path}${h.queryKeys.length ? ` ?keys=${h.queryKeys.join(",")}` : ""}`;
}

/**
 * The single request allowlist. POST: only the login form. GET: the login page (optionally with a message key), the post-login
 * landing, the portfolio SEARCH (never an `action=` such as addreceipt), the read-only OVERVIEW of one numeric booking
 * (action=edit&id=<digits>, optionally shownote=1) and the RECEIPTS page of one numeric booking.
 * Any repeated query key is refused. Anything else throws.
 */
export function assertAllowed(method: IsellMethod, url: URL, config: IsellReaderConfig): void {
  const base = new URL(config.baseUrl);
  const refuse = (): never => {
    throw new IsellBlockedRequestError(method, describeTarget(url, base));
  };
  const hostOk = base.hostname === new URL(DEFAULT_ISELL_BASE_URL).hostname || (config.allowLoopback && isLoopbackHost(base.hostname));
  if (!hostOk) refuse();
  if (url.origin !== base.origin) refuse();
  if (url.username !== "" || url.password !== "" || url.hash !== "") refuse();
  // Anything but loopback (tests) must be https on the default port.
  if (!isLoopbackHost(url.hostname) && (url.protocol !== "https:" || url.port !== "")) refuse();

  const keys = Array.from(url.searchParams.keys());
  if (new Set(keys).size !== keys.length) refuse();

  if (method === "POST") {
    if (url.pathname !== LOGIN_PATH || keys.length > 0) refuse();
    return;
  }
  if (method !== "GET") refuse();
  if (url.pathname === LOGIN_PATH) {
    if (isLoginHandoff(url, keys)) return;
    if (!keys.every((k) => LOGIN_MESSAGE_KEYS.has(k))) refuse();
    return;
  }
  if (LANDING_PATHS.includes(url.pathname) || (method === "GET" && url.pathname === BLOCKED_PATH)) {
    if (keys.length > 0) refuse();
    return;
  }
  if (url.pathname === SEARCH_PATH && url.searchParams.get("action") === "edit") {
    const id = url.searchParams.get("id") ?? "";
    const note = url.searchParams.get("shownote");
    if (!keys.every((k) => OVERVIEW_KEYS.has(k)) || !keys.includes("id") || !/^\d{1,20}$/.test(id) || (note !== null && note !== "1")) refuse();
    return;
  }
  if (url.pathname === SEARCH_PATH) {
    if (!keys.every((k) => SEARCH_KEYS.has(k))) refuse();
    if ((url.searchParams.get("action") ?? "") !== "") refuse();
    if ((url.searchParams.get("reference") ?? "") === "") refuse();
    return;
  }
  if (url.pathname === FINANCIAL_PATH) {
    const id = url.searchParams.get("bookingid") ?? "";
    if (keys.length !== 2 || url.searchParams.get("action") !== "receipts" || !/^\d{1,20}$/.test(id)) refuse();
    return;
  }
  refuse();
}

export interface IsellClientOptions {
  /** Cookies of a saved session (name -> value). */
  cookies?: Record<string, string>;
  config?: IsellReaderConfig;
  fetchImpl?: typeof fetch;
  /** Opt-in diagnostics: called for every request and redirect hop. Receives no values, cookies or bodies. */
  onHop?: (hop: IsellHop) => void;
}

interface Page {
  status: number;
  html: string;
  finalUrl: URL;
  /** Set when the request stopped at a redirect (stopAtRedirect) instead of following it. */
  location: URL | null;
}

export class IsellClient {
  private readonly config: IsellReaderConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly onHop: ((hop: IsellHop) => void) | undefined;
  private readonly jar = new Map<string, string>();

  constructor(options: IsellClientOptions = {}) {
    this.config = options.config ?? getIsellReaderConfig();
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.onHop = options.onHop;
    for (const [k, v] of Object.entries(options.cookies ?? {})) this.jar.set(k, v);
  }

  /** The cookies to store with the session. Never logged. */
  exportCookies(): Record<string, string> {
    return Object.fromEntries(this.jar);
  }

  /** Logs in with the username and password. Returns the trading name shown in iSell's footer (null when not shown). */
  async login(username: string, password: string): Promise<{ tradingName: string | null }> {
    const loginUrl = this.url(LOGIN_PATH);
    const first = await this.request("GET", loginUrl, null, { expectLogin: true });
    this.throwForState(detectState(first.html), first.status);
    const form = parseLoginPage(first.html);
    if (form.actionPath !== LOGIN_PATH) throw new IsellReaderError("site_changed", "login form action changed");

    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(form.hidden)) body.set(k, v);
    body.set(form.usernameField, username);
    body.set(form.passwordField, password);
    if (form.submit) body.set(form.submit.name, form.submit.value);

    const after = await this.request("POST", loginUrl, body.toString(), { expectLogin: true });
    const state = detectState(after.html);
    if (state === "logged_in") return { tradingName: parseFooterTradingName(after.html) };
    if (state === "login_page") throw new IsellReaderError("bad_login");
    this.throwForState(state, after.status);
    throw new IsellReaderError("site_changed", "login result not recognised");
  }

  /**
   * Searches portfolios by reference. A single hit makes iSell redirect to the booking: that redirect is NOT followed, only its
   * portfolioid is read, so `portfolioId` is set and `html` is empty. Otherwise `html` is the results page.
   */
  async search(hayRef: string): Promise<{ html: string; portfolioId: string | null }> {
    const url = this.url(SEARCH_PATH);
    url.searchParams.set("reference", hayRef);
    url.searchParams.set("submit", "submit");
    const page = await this.request("GET", url, null, { stopAtRedirect: true });
    if (!page.location) return { html: page.html, portfolioId: null };
    const base = new URL(this.config.baseUrl);
    // A HAY the login may not open sends the search to iSell's Access Blocked notice.
    if (page.location.host === base.host && page.location.pathname === BLOCKED_PATH) {
      throw new IsellReaderError("no_access", "iSell says this login may not open this booking");
    }
    // A single match can go straight to the booking page (seen live 22 Dec 2026): boportfolios.pl?action=edit&id=<id>.
    // The id is taken from the address only; the page itself is not requested here.
    const direct = page.location.host === base.host && page.location.pathname === SEARCH_PATH && page.location.searchParams.get("action") === "edit" ? page.location.searchParams.get("id") : null;
    if (direct !== null) {
      if (!/^\d{1,20}$/.test(direct)) throw new IsellReaderError("site_changed", "search redirect not understood: booking id not numeric");
      return { html: "", portfolioId: direct };
    }
    const id = page.location.searchParams.get("portfolioid");
    if (page.location.host !== base.host || id === null || !/^\d{1,20}$/.test(id)) {
      throw new IsellReaderError("site_changed", `search redirect not understood: ${describeTarget(page.location, base)}`);
    }
    return { html: "", portfolioId: id };
  }

  /** The Receipts page of one iSell booking (numeric id only). */
  async getReceiptsHtml(isellBookingId: string): Promise<string> {
    if (!/^\d{1,20}$/.test(isellBookingId)) throw new IsellReaderError("wrong_booking", "booking id not numeric");
    const url = this.url(FINANCIAL_PATH);
    url.searchParams.set("action", "receipts");
    url.searchParams.set("bookingid", isellBookingId);
    const page = await this.request("GET", url, null);
    if (page.status === 404) throw new IsellReaderError("not_found");
    return page.html;
  }

  /** The Overview page of one iSell booking (numeric id only): header, financials, passengers and the booking's elements. */
  async getOverviewHtml(isellBookingId: string): Promise<string> {
    if (!/^\d{1,20}$/.test(isellBookingId)) throw new IsellReaderError("wrong_booking", "booking id not numeric");
    const url = this.url(SEARCH_PATH);
    url.searchParams.set("action", "edit");
    url.searchParams.set("id", isellBookingId);
    const page = await this.request("GET", url, null);
    if (page.status === 404) throw new IsellReaderError("not_found");
    return page.html;
  }

  private url(path: string): URL {
    return new URL(path, `${this.config.baseUrl}/`);
  }

  private throwForState(state: IsellPageState, status: number): void {
    if (state === "captcha") throw new IsellReaderError("captcha");
    if (state === "mfa") throw new IsellReaderError("needs_mfa");
    if (state === "locked") throw new IsellReaderError("locked");
    if (state === "login_refused") throw new IsellReaderError("bad_login");
    if (status === 429) throw new IsellReaderError("rate_limited");
  }

  private cookieHeader(): string {
    return Array.from(this.jar, ([k, v]) => `${k}=${v}`).join("; ");
  }

  private storeCookies(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";");
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a) => {
        const [k, v] = a.split("=").map((s) => s.trim());
        if (k.toLowerCase() === "max-age") return Number(v) <= 0;
        if (k.toLowerCase() === "expires") return Number.isFinite(Date.parse(v)) && Date.parse(v) <= Date.now();
        return false;
      });
      if (value === "" || expired) this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }

  /** One request through the allowlist, following redirects by hand (each hop is checked and its cookies kept). */
  private async request(method: IsellMethod, start: URL, body: string | null, opts: { expectLogin?: boolean; stopAtRedirect?: boolean } = {}): Promise<Page> {
    const base = new URL(this.config.baseUrl);
    let url = start;
    let currentMethod = method;
    let currentBody = body;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      try {
        assertAllowed(currentMethod, url, this.config);
      } catch (err) {
        if (err instanceof IsellBlockedRequestError) this.onHop?.(hopOf(currentMethod, null, url, base));
        throw err;
      }
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method: currentMethod,
          redirect: "manual",
          signal: AbortSignal.timeout(this.config.timeoutMs ?? ISELL_READER_LIMITS.requestTimeoutMs),
          headers: {
            Cookie: this.cookieHeader(),
            Accept: "text/html",
            "User-Agent": "Travana-iSell-Reader/1.0",
            ...(currentBody !== null ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
          },
          ...(currentBody !== null ? { body: currentBody } : {}),
        });
      } catch (err) {
        throw mapFetchError(err);
      }
      this.onHop?.(hopOf(currentMethod, res.status, url, base));
      this.storeCookies(res);

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        await res.arrayBuffer().catch(() => undefined);
        if (!location) throw new IsellReaderError("site_changed", `redirect ${res.status} without a location`);
        let next: URL;
        try {
          // A relative Location is resolved against the URL that answered.
          next = new URL(location, url);
        } catch {
          throw new IsellReaderError("site_changed", `redirect ${res.status} location unreadable`);
        }
        if (next.pathname === LOGIN_PATH && next.host === base.host && !opts.expectLogin) throw new IsellSessionExpiredError();
        if (opts.stopAtRedirect) return { status: res.status, html: "", finalUrl: url, location: next };
        try {
          assertAllowed("GET", next, this.config);
        } catch (err) {
          if (err instanceof IsellBlockedRequestError) {
            this.onHop?.(hopOf("GET", null, next, base));
            throw new IsellReaderError("site_changed", `redirect ${res.status} → ${describeTarget(next, base)}`);
          }
          throw err;
        }
        url = next;
        currentMethod = "GET";
        currentBody = null;
        continue;
      }

      if (res.status === 429) throw new IsellReaderError("rate_limited");
      if (res.status >= 500) throw new IsellReaderError("http_5xx", String(res.status));
      let html: string;
      try {
        html = await res.text();
      } catch (err) {
        throw mapFetchError(err);
      }
      if (res.status >= 400 && res.status !== 404) throw new IsellReaderError("site_changed", `unexpected status ${res.status}`);
      // Any page with a password box (the login page, a refused or locked login) for a request that needs a session: the session
      // is gone, so the session layer logs in once more.
      if (!opts.expectLogin && res.status < 400) {
        const state = detectState(html);
        if (state === "login_page" || state === "login_refused" || state === "locked") throw new IsellSessionExpiredError();
      }
      return { status: res.status, html, finalUrl: url, location: null };
    }
    throw new IsellReaderError("site_changed", "too many redirects");
  }
}

function mapFetchError(err: unknown): IsellReaderError {
  if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) return new IsellReaderError("timeout");
  return new IsellReaderError("network");
}
