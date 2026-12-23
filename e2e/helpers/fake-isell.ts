/**
 * A loopback HTTP server that stands in for iSell (the booking system Travana's reader logs in to), so the suite can run the
 * REAL reader (login, search, Overview, Receipts) without anything leaving this machine. The test server is pointed at it with
 * ISELL_BASE_URL + ISELL_ALLOW_LOOPBACK (env.ts); the safety guard refuses any other ISELL_BASE_URL.
 *
 * Every page is one of the SYNTHETIC fixtures of the reader's own unit tests (server/v2/modules/isell-reader/__fixtures__):
 * invented names, HAY-1000001, booking id 10000001, trading name "Test Travel Deals". No real iSell page is ever used here.
 *
 *  - Logins (decided by the username, password FAKE_ISELL_PASSWORD for all that sign in):
 *      FAKE_ISELL_USER    signs in; trading name "Test Travel Deals" (the one the fixture pages show)
 *      FAKE_ISELL_OTHER   signs in; trading name "Other Travel Co" (its footer differs from the booking pages: wrong agency)
 *      FAKE_ISELL_LOCKED  answers iSell's "locked" notice
 *      FAKE_ISELL_DOWN    the login answers 503 (iSell is down)
 *      anything else      iSell's "Login failed" page
 *  - Pages (need the cookie a login sets, else 302 to the login page):
 *      GET /backoffice/boportfolios.pl?reference=HAY-1000001   302 -> ?action=edit&id=10000001
 *      GET /backoffice/boportfolios.pl?reference=<other>        the "no results" page
 *      GET /backoffice/boportfolios.pl?action=edit&id=10000001  the Overview page
 *      GET /backoffice/bofinancial.pl?action=receipts&bookingid=10000001   the Receipts page
 *
 * Every request is recorded (method, path, query KEY names only: never a value, a cookie or a body). Specs read the record through
 * `fakeIsell` below (they run in other processes than the server that hosts the fake).
 */
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FAKE_ISELL_PORT, FAKE_ISELL_URL } from "./env";

export { FAKE_ISELL_PORT, FAKE_ISELL_URL };

export const FAKE_ISELL_USER = "e2e-isell-user";
export const FAKE_ISELL_OTHER = "e2e-isell-other";
export const FAKE_ISELL_LOCKED = "e2e-isell-locked";
export const FAKE_ISELL_DOWN = "e2e-isell-down";
export const FAKE_ISELL_PASSWORD = "e2e-isell-password-not-real";
/** The invented booking the fake knows (from the reader's synthetic fixtures). */
export const FAKE_ISELL_HAY = "HAY-1000001";
export const FAKE_ISELL_BOOKING_ID = "10000001";
export const FAKE_ISELL_TRADING_NAME = "Test Travel Deals";
export const FAKE_ISELL_OTHER_TRADING_NAME = "Other Travel Co";

const FIXTURES = path.join(fileURLToPath(new URL("../..", import.meta.url)), "server", "v2", "modules", "isell-reader", "__fixtures__");
const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), "utf8");

export interface RecordedIsellRequest {
  seq: number;
  method: string;
  path: string;
  /** Names of the query parameters only. */
  queryKeys: string[];
  status: number;
}

const COOKIE_NAME = "e2e_isell_session";

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });
}

function html(res: ServerResponse, status: number, body: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", ...headers });
  res.end(body);
}

function redirect(res: ServerResponse, location: string, headers: Record<string, string> = {}): void {
  res.writeHead(302, { Location: location, ...headers });
  res.end();
}

function sessionUser(req: IncomingMessage): string | null {
  const cookie = req.headers.cookie ?? "";
  const m = new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`).exec(cookie);
  const user = m ? decodeURIComponent(m[1]) : null;
  return user === FAKE_ISELL_USER || user === FAKE_ISELL_OTHER ? user : null;
}

/** The fixture pages all say "Test Travel Deals"; the "other agency" login sees the same pages under another trading name only in the footer. */
function forUser(user: string, page: string): string {
  return user === FAKE_ISELL_OTHER ? page.replace(`/ ${FAKE_ISELL_TRADING_NAME} (`, `/ ${FAKE_ISELL_OTHER_TRADING_NAME} (`) : page;
}

export interface RunningFakeIsell {
  url: string;
  close: () => Promise<void>;
}

/** Starts the fake on 127.0.0.1 only. Throws if the port is taken (a leftover run). */
export async function startFakeIsell(port: number = FAKE_ISELL_PORT): Promise<RunningFakeIsell> {
  const calls: RecordedIsellRequest[] = [];
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (url.pathname === "/__control/requests" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(calls));
      return;
    }

    const record = (status: number): void => {
      calls.push({ seq: calls.length + 1, method: req.method ?? "GET", path: url.pathname, queryKeys: Array.from(new Set(url.searchParams.keys())), status });
    };
    const answerHtml = (status: number, body: string, headers: Record<string, string> = {}): void => {
      record(status);
      html(res, status, body, headers);
    };
    const answerRedirect = (location: string, headers: Record<string, string> = {}): void => {
      record(302);
      redirect(res, location, headers);
    };

    // ── login ──
    if (url.pathname === "/extranet/login.pl") {
      if (req.method === "POST") {
        const form = new URLSearchParams(await readBody(req));
        const username = form.get("username") ?? "";
        const password = form.get("password") ?? "";
        if (username === FAKE_ISELL_DOWN) return answerHtml(503, "Service unavailable");
        if (username === FAKE_ISELL_LOCKED) {
          return answerHtml(200, fixture("login-locked.html"));
        }
        if ((username === FAKE_ISELL_USER || username === FAKE_ISELL_OTHER) && password === FAKE_ISELL_PASSWORD) {
          return answerHtml(200, forUser(username, fixture("after-login.html")), { "Set-Cookie": `${COOKIE_NAME}=${encodeURIComponent(username)}; Path=/; HttpOnly` });
        }
        return answerHtml(200, fixture("login-refused.html"));
      }
      return answerHtml(200, fixture("login-page.html"));
    }

    // ── everything else needs the session ──
    const user = sessionUser(req);
    if (!user) return answerRedirect("/extranet/login.pl");

    if (url.pathname === "/extranet/" || url.pathname === "/extranet/index.pl") return answerHtml(200, forUser(user, fixture("after-login.html")));

    if (url.pathname === "/backoffice/boportfolios.pl") {
      if (url.searchParams.get("action") === "edit") {
        return url.searchParams.get("id") === FAKE_ISELL_BOOKING_ID ? answerHtml(200, forUser(user, fixture("overview-package.html"))) : answerHtml(404, "Not found");
      }
      const reference = (url.searchParams.get("reference") ?? "").trim().toUpperCase();
      if (reference === FAKE_ISELL_HAY) return answerRedirect(`/backoffice/boportfolios.pl?action=edit&id=${FAKE_ISELL_BOOKING_ID}`);
      return answerHtml(200, forUser(user, fixture("search-none.html")));
    }

    if (url.pathname === "/backoffice/bofinancial.pl") {
      if (url.searchParams.get("action") === "receipts" && url.searchParams.get("bookingid") === FAKE_ISELL_BOOKING_ID) {
        return answerHtml(200, forUser(user, fixture("receipts-single.html")));
      }
      return answerHtml(404, "Not found");
    }

    return answerHtml(404, "Not found");
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
  const actual = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${actual}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// ── The client specs use ──

export const fakeIsell = {
  /** Every request the fake has answered so far (all agencies, all specs: filter by what you did, read `seq` before and after). */
  async requests(): Promise<RecordedIsellRequest[]> {
    const res = await fetch(`${FAKE_ISELL_URL}/__control/requests`);
    if (!res.ok) throw new Error(`fake iSell /requests -> ${res.status}`);
    return (await res.json()) as RecordedIsellRequest[];
  },
};
