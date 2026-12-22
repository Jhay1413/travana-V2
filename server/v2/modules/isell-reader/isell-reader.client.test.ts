import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getIsellReaderConfig, type IsellReaderConfig } from "./isell-reader.config";
import { assertAllowed, IsellClient } from "./isell-reader.client";
import { IsellBlockedRequestError, IsellReaderError, IsellSessionExpiredError } from "./isell-reader.errors";
import { fixture } from "./isell-reader.fixtures";
import { parseReceipts } from "./isell-reader.parser";
import { parseOverview } from "./isell-reader.overview-parser";

// A fake iSell on 127.0.0.1 started inside the test. It records every request so the tests can prove the client never asks for
// anything outside the allowlist. No test here ever touches the network beyond this loopback server.

const GOOD_COOKIE = "sid=session-1";
let server: Server;
let baseUrl = "";
let requests: string[] = [];
let config: IsellReaderConfig;

const hasSession = (req: IncomingMessage): boolean => (req.headers.cookie ?? "").includes(GOOD_COOKIE);
const html = (res: ServerResponse, body: string, status = 200): void => {
  res.writeHead(status, { "Content-Type": "text/html" });
  res.end(body);
};
const redirect = (res: ServerResponse, to: string, extra: Record<string, string | string[]> = {}): void => {
  res.writeHead(302, { Location: to, ...extra });
  res.end();
};

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://fake");
    requests.push(`${req.method} ${url.pathname}${url.search}`);
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => {
      if (url.pathname === "/extranet/login.pl" && req.method === "GET") {
        // iSell sends the page back with a message in the query; with a session it carries on to the landing page.
        if (url.searchParams.get("msg") === "ok" && hasSession(req)) return redirect(res, "/extranet/");
        if (url.searchParams.get("error")) return html(res, fixture("login-refused.html"));
        return html(res, fixture("login-page.html"));
      }
      if (url.pathname === "/extranet/login.pl" && req.method === "POST") {
        const form = new URLSearchParams(body);
        if (form.get("username") === "relative-user") return redirect(res, "login.pl?msg=ok", { "Set-Cookie": "sid=session-1; Path=/" });
        if (form.get("username") === "bounce-user") return redirect(res, "/extranet/login.pl?error=1");
        if (form.get("username") === "locked-user") return html(res, fixture("login-locked.html"));
        if (form.get("username") === "mfa-user") return html(res, fixture("login-mfa.html"));
        if (form.get("username") === "captcha-user") return html(res, fixture("login-captcha.html"));
        if (form.get("username") === "limited-user") return html(res, "slow down", 429);
        if (form.get("username") === "down-user") return html(res, "oops", 503);
        if (form.get("username") !== "agency.user" || form.get("password") !== "right-password" || form.get("clientcode") !== "TESTCODE") return html(res, fixture("login-refused.html"));
        return redirect(res, "/extranet/", { "Set-Cookie": ["sid=session-1; Path=/; HttpOnly", "tracker=abc; Path=/"] });
      }
      if (url.pathname === "/extranet/") return hasSession(req) ? html(res, fixture("after-login.html")) : redirect(res, "/extranet/login.pl");
      if (!hasSession(req)) return redirect(res, "/extranet/login.pl");
      if (url.pathname === "/backoffice/boportfolios.pl" && url.searchParams.get("action") === "edit") {
        const id = url.searchParams.get("id");
        if (id === "10000001") return html(res, fixture("overview-package.html"));
        if (id === "10000404") return html(res, "gone", 404);
        if (id === "10000067") return redirect(res, "/backoffice/boportfolios.pl?action=delete&id=10000067");
        return html(res, fixture("login-refused.html"));
      }
      if (url.pathname === "/backoffice/boportfolios.pl") {
        const ref = url.searchParams.get("reference");
        if (ref === "HAY-1000001") return html(res, fixture("search-one.html"));
        if (ref === "HAY-1000003") return redirect(res, "/backoffice/boportfolios.pl?action=edit&id=10000003&shownote=1");
        if (ref === "HAY-1000004") return redirect(res, "/backoffice/boblocked.pl");
        if (ref === "HAY-1000005") return redirect(res, "/backoffice/boportfolios.pl?action=edit&id=abc");
        if (ref === "HAY-1000002") return redirect(res, "/backoffice/boportfolios.pl?msg=bookingcompare&searchcompare=1&submit=submit&portfolioid=10000002&hmid=30000001");
        if (url.searchParams.get("portfolioid")) return html(res, "<html><body>compare</body></html>");
        return html(res, fixture("search-none.html"));
      }
      if (url.pathname === "/backoffice/bofinancial.pl") {
        const id = url.searchParams.get("bookingid");
        if (id === "10000001") return html(res, fixture("receipts-single.html"));
        if (id === "10000050") return setTimeout(() => html(res, fixture("receipts-single.html")), 400);
        if (id === "10000067") return redirect(res, "https://evil.example/x?token=secret-value");
        if (id === "10000068") return html(res, fixture("login-refused.html"));
        if (id === "10000069") return redirect(res, "/fusion/cardpayment.pl?ibos=1&ibos=2");
        if (id === "10000066") return redirect(res, "/fusion/cardpayment.pl?ibos=1&systemid=10000066");
        if (id === "10000404") return html(res, "gone", 404);
        if (id === "10000500") return html(res, "boom", 500);
        return html(res, fixture("receipts-empty.html"));
      }
      return html(res, "unexpected", 418);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  config = { baseUrl, allowLoopback: true, timeoutMs: 200 };
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  requests = [];
});

const login = (c: IsellClient, user = "agency.user", pass = "right-password") => c.login(user, pass);

describe("request allowlist (assertAllowed)", () => {
  const prod: IsellReaderConfig = { baseUrl: "https://hay.isell.traveltek.net", allowLoopback: false, timeoutMs: 1000 };
  const u = (path: string) => new URL(path, "https://hay.isell.traveltek.net");

  it("allows the post-login hand-off seen live (login.pl?action&clientcode&wherewewere), but never a log-out or odd action", () => {
    for (const path of [
      "/extranet/login.pl?action=login&clientcode=abc&wherewewere=%2Fextranet%2F",
      "/extranet/login.pl?action=postlogin&clientcode=abc",
      "/extranet/login.pl?action=redirect&wherewewere=x",
    ]) expect(() => assertAllowed("GET", u(path), prod), path).not.toThrow();
    for (const path of [
      "/extranet/login.pl?action=logout&clientcode=abc",
      "/extranet/login.pl?action=LogOff",
      "/extranet/login.pl?action=resetpassword&clientcode=abc",
      "/extranet/login.pl?action=delete_user",
      "/extranet/login.pl?action=go%3Bsomething&clientcode=abc",
      "/extranet/login.pl?action=login&clientcode=a&clientcode=b",
      "/extranet/login.pl?action=login&other=1",
      "/extranet/login.pl?clientcode=abc&wherewewere=x",
    ]) expect(() => assertAllowed("GET", u(path), prod), path).toThrow(IsellBlockedRequestError);
  });

  it("allows iSell's read-only Access Blocked notice, with no query and never as a POST", () => {
    expect(() => assertAllowed("GET", u("/backoffice/boblocked.pl"), prod)).not.toThrow();
    expect(() => assertAllowed("GET", u("/backoffice/boblocked.pl?action=x"), prod)).toThrow(IsellBlockedRequestError);
    expect(() => assertAllowed("POST", u("/backoffice/boblocked.pl"), prod)).toThrow(IsellBlockedRequestError);
  });

  it("allows exactly the login POST and the read-only GETs", () => {
    expect(() => assertAllowed("POST", u("/extranet/login.pl"), prod)).not.toThrow();
    for (const path of [
      "/extranet/login.pl",
      "/extranet/",
      "/extranet/index.pl",
      "/backoffice/boportfolios.pl?reference=HAY-1000001&submit=submit",
      "/extranet/login.pl?error=1",
      "/extranet/login.pl?msg=ok&from=x",
      "/backoffice/bofinancial.pl?action=receipts&bookingid=10000001",
      "/backoffice/boportfolios.pl?action=edit&id=10000001",
      "/backoffice/boportfolios.pl?action=edit&id=10000001&shownote=1",
      "/backoffice/boportfolios.pl?id=10000001&action=edit",
    ]) expect(() => assertAllowed("GET", u(path), prod), path).not.toThrow();
  });

  it("refuses every other path and method, including the dangerous controls", () => {
    const refused: [("GET" | "POST"), string][] = [
      ["POST", "/extranet/index.pl"],
      ["POST", "/backoffice/boportfolios.pl?reference=HAY-1000001"],
      ["POST", "/backoffice/bofinancial.pl?action=receipts&bookingid=10000001"],
      ["POST", "/extranet/login.pl?x=1"],
      ["GET", "/backoffice/bofinancial.pl?action=addreceipt&bookingid=10000001"],
      ["GET", "/backoffice/bofinancial.pl?action=receipts&bookingid=10000001&extra=1"],
      ["GET", "/backoffice/bofinancial.pl?action=receipts&bookingid=abc"],
      ["GET", "/backoffice/bofinancial.pl?action=receipts"],
      // The overview is exactly action=edit + a numeric id (+ shownote=1): nothing else, never another action or method.
      ["GET", "/backoffice/boportfolios.pl?action=edit"],
      ["GET", "/backoffice/boportfolios.pl?action=edit&id=abc"],
      ["GET", "/backoffice/boportfolios.pl?action=edit&id="],
      ["GET", "/backoffice/boportfolios.pl?action=edit&id=10000001&extra=1"],
      ["GET", "/backoffice/boportfolios.pl?action=edit&id=10000001&shownote=2"],
      ["GET", "/backoffice/boportfolios.pl?action=edit&id=10000001&reference=HAY-1000001"],
      ["GET", "/backoffice/boportfolios.pl?action=edit&id=10000001&id=10000002"],
      ["GET", "/backoffice/boportfolios.pl?action=edit;id=10000001"],
      ["GET", "/backoffice/boportfolios.pl?action=delete&id=10000001"],
      ["GET", "/backoffice/boportfolios.pl?action=clone&id=10000001"],
      ["GET", "/backoffice/boportfolios.pl?action=passenger_edit&bookingid=10000001&id=40000001"],
      ["GET", "/backoffice/boportfolios.pl?action=supplier&supplierid=500001&bookingid=10000001"],
      ["GET", "/backoffice/bobookingelements.pl?action=packages_addedit&bookingid=10000001&id=6000001"],
      ["POST", "/backoffice/boportfolios.pl?action=edit&id=10000001"],
      ["GET", "/backoffice/boportfolios.pl?action=addreceipt;bookingid=10000001"],
      ["GET", "/backoffice/boportfolios.pl?reference=HAY-1000001&action=documentation"],
      ["GET", "/backoffice/boportfolios.pl?reference=HAY-1000001&receiptid=1"],
      ["GET", "/backoffice/boportfolios.pl"],
      // The booking-compare page is never requested (the search redirect is read, not followed).
      ["GET", "/backoffice/boportfolios.pl?msg=bookingcompare&searchcompare=1&submit=submit&portfolioid=10000001&hmid=30000001"],
      ["GET", "/backoffice/boportfolios.pl?portfolioid=10000001"],
      ["GET", "/extranet/login.pl?action=logout"],
      ["GET", "/extranet/login.pl?error=1&error=2"],
      ["GET", "/backoffice/boportfolios.pl?reference=HAY-1000001&reference=HAY-1000002"],
      ["GET", "/backoffice/bofinancial.pl?action=receipts&bookingid=1&bookingid=2"],
      ["GET", "/fusion/cardpayment.pl?ibos=1&systemid=10000001"],
      ["GET", "/backoffice/borefund.pl"],
      ["GET", "/extranet/login.pl?action=logout"],
      ["GET", "/extranet/crm.pl"],
    ];
    for (const [method, path] of refused) expect(() => assertAllowed(method, u(path), prod), `${method} ${path}`).toThrow(IsellBlockedRequestError);
  });

  it("refuses a non-default port on the real host", () => {
    expect(() => assertAllowed("GET", new URL("https://hay.isell.traveltek.net:8443/extranet/login.pl"), { ...prod, baseUrl: "https://hay.isell.traveltek.net:8443" })).toThrow(IsellBlockedRequestError);
  });

  it("refuses other hosts, plain http and credentials in the URL", () => {
    expect(() => assertAllowed("GET", new URL("https://evil.example/extranet/login.pl"), prod)).toThrow(IsellBlockedRequestError);
    expect(() => assertAllowed("GET", new URL("http://hay.isell.traveltek.net/extranet/login.pl"), prod)).toThrow(IsellBlockedRequestError);
    expect(() => assertAllowed("GET", new URL("https://user:pw@hay.isell.traveltek.net/extranet/login.pl"), prod)).toThrow(IsellBlockedRequestError);
  });

  it("a configured base URL on another host never passes, even when loopback is allowed for localhost only", () => {
    const other: IsellReaderConfig = { baseUrl: "https://other.example", allowLoopback: true, timeoutMs: 1000 };
    expect(() => assertAllowed("GET", new URL("https://other.example/extranet/login.pl"), other)).toThrow(IsellBlockedRequestError);
  });

  it("allows loopback only when explicitly enabled", () => {
    const loop: IsellReaderConfig = { baseUrl: "http://127.0.0.1:9", allowLoopback: false, timeoutMs: 1000 };
    expect(() => assertAllowed("GET", new URL("http://127.0.0.1:9/extranet/login.pl"), loop)).toThrow(IsellBlockedRequestError);
    expect(() => assertAllowed("GET", new URL("http://127.0.0.1:9/extranet/login.pl"), { ...loop, allowLoopback: true })).not.toThrow();
  });
});

describe("config", () => {
  it("defaults to the iSell host and allows loopback only under test or the explicit flag", () => {
    expect(getIsellReaderConfig({ NODE_ENV: "production" } as NodeJS.ProcessEnv)).toMatchObject({ baseUrl: "https://hay.isell.traveltek.net", allowLoopback: false });
    expect(getIsellReaderConfig({ NODE_ENV: "test" } as NodeJS.ProcessEnv).allowLoopback).toBe(true);
    expect(getIsellReaderConfig({ NODE_ENV: "development", ISELL_ALLOW_LOOPBACK: "1" } as NodeJS.ProcessEnv).allowLoopback).toBe(true);
    // Never in production, whatever the flag says.
    expect(getIsellReaderConfig({ NODE_ENV: "production", ISELL_ALLOW_LOOPBACK: "1" } as NodeJS.ProcessEnv).allowLoopback).toBe(false);
    expect(getIsellReaderConfig({ NODE_ENV: "production", ISELL_ALLOW_LOOPBACK: "true" } as NodeJS.ProcessEnv).allowLoopback).toBe(false);
    expect(getIsellReaderConfig({ NODE_ENV: "production", ISELL_BASE_URL: "https://x.test/" } as NodeJS.ProcessEnv).baseUrl).toBe("https://x.test");
  });
});

describe("login", () => {
  it("logs in with the page's hidden fields and returns the trading name; keeps the session cookies", async () => {
    const c = new IsellClient({ config });
    expect(await login(c)).toEqual({ tradingName: "Test Travel Deals" });
    expect(c.exportCookies()).toEqual({ sid: "session-1", tracker: "abc" });
    expect(requests).toEqual(["GET /extranet/login.pl", "POST /extranet/login.pl", "GET /extranet/"]);
  });

  it.each([
    ["wrong password", "agency.user", "nope", "bad_login"],
    ["locked", "locked-user", "x", "locked"],
    ["login code", "mfa-user", "x", "needs_mfa"],
    ["captcha", "captcha-user", "x", "captcha"],
    ["rate limited", "limited-user", "x", "rate_limited"],
    ["server error", "down-user", "x", "http_5xx"],
  ])("%s -> %s", async (_name, user, pass, code) => {
    const c = new IsellClient({ config });
    await expect(login(c, user, pass)).rejects.toMatchObject({ code });
  });

  it("never sends the password anywhere but the login POST", async () => {
    const c = new IsellClient({ config });
    await login(c);
    expect(requests.filter((r) => r.includes("right-password"))).toEqual([]);
    expect(requests.filter((r) => r.startsWith("POST"))).toEqual(["POST /extranet/login.pl"]);
  });
});

describe("reading", () => {
  it("searches and reads the receipts of an iSell booking", async () => {
    const c = new IsellClient({ config });
    await login(c);
    const found = await c.search("HAY-1000001");
    expect(found.portfolioId).toBeNull();
    expect(found.html).toContain("HAY-1000001");
    const page = parseReceipts(await c.getReceiptsHtml("10000001"));
    expect(page.reference).toBe("HAY-1000001");
    expect(requests.at(-2)).toBe("GET /backoffice/boportfolios.pl?reference=HAY-1000001&submit=submit");
    expect(requests.at(-1)).toBe("GET /backoffice/bofinancial.pl?action=receipts&bookingid=10000001");
  });

  it("reads the overview of an iSell booking with the one allowed request", async () => {
    const c = new IsellClient({ config });
    await login(c);
    const page = parseOverview(await c.getOverviewHtml("10000001"));
    expect(page.reference).toBe("HAY-1000001");
    expect(requests.at(-1)).toBe("GET /backoffice/boportfolios.pl?action=edit&id=10000001");
  });

  it("an overview id that is not numeric never leaves the client, a 404 is not_found, a redirect to another action is refused", async () => {
    const c = new IsellClient({ config });
    await login(c);
    const before = requests.length;
    await expect(c.getOverviewHtml("10000001&action=delete")).rejects.toMatchObject({ code: "wrong_booking" });
    expect(requests.length).toBe(before);
    await expect(c.getOverviewHtml("10000404")).rejects.toMatchObject({ code: "not_found" });
    await expect(c.getOverviewHtml("10000067")).rejects.toMatchObject({ code: "site_changed" });
    expect(requests.some((r) => r.includes("action=delete"))).toBe(false);
  });

  it("follows the search redirect that names the booking", async () => {
    const c = new IsellClient({ config });
    await login(c);
    expect((await c.search("HAY-1000002")).portfolioId).toBe("10000002");
    // The redirect is read, never followed: the compare page is not requested.
    expect(requests).toEqual(["GET /extranet/login.pl", "POST /extranet/login.pl", "GET /extranet/", "GET /backoffice/boportfolios.pl?reference=HAY-1000002&submit=submit"]);
  });

  it("a single match that goes straight to the booking page gives its id, without opening that page (seen live)", async () => {
    const c = new IsellClient({ config });
    await login(c);
    expect((await c.search("HAY-1000003")).portfolioId).toBe("10000003");
    expect(requests.at(-1)).toBe("GET /backoffice/boportfolios.pl?reference=HAY-1000003&submit=submit");
  });

  it("a search sent to iSell's Access Blocked notice is no_access; a direct redirect with a non-numeric id is a changed site", async () => {
    const c = new IsellClient({ config });
    await login(c);
    await expect(c.search("HAY-1000004")).rejects.toMatchObject({ code: "no_access" });
    await expect(c.search("HAY-1000005")).rejects.toMatchObject({ code: "site_changed" });
  });

  it("a non-numeric booking id never leaves the client", async () => {
    const c = new IsellClient({ config });
    await login(c);
    const before = requests.length;
    await expect(c.getReceiptsHtml("10000001&action=addreceipt")).rejects.toMatchObject({ code: "wrong_booking" });
    expect(requests.length).toBe(before);
  });

  it("a redirect to a page outside the allowlist (Take Payment) is refused as site_changed and not followed", async () => {
    const c = new IsellClient({ config });
    await login(c);
    await expect(c.getReceiptsHtml("10000066")).rejects.toMatchObject({ code: "site_changed" });
    expect(requests.some((r) => r.includes("cardpayment"))).toBe(false);
  });

  it("the blocked-redirect error says where it went (scheme, same host, path, query KEY names) and nothing else", async () => {
    const c = new IsellClient({ config });
    await login(c);
    const err = await c.getReceiptsHtml("10000066").catch((e: unknown) => e as IsellReaderError);
    expect(err.detail).toBe("redirect 302 → http same-host /fusion/cardpayment.pl ?keys=ibos,systemid");
  });

  it("a redirect to another host never names that host or any query value", async () => {
    const c = new IsellClient({ config });
    await login(c);
    const err = await c.getReceiptsHtml("10000067").catch((e: unknown) => e as IsellReaderError);
    expect(err.detail).toBe("redirect 302 → https other-host /x ?keys=token");
    expect(JSON.stringify(err.message)).not.toMatch(/evil|secret-value/);
  });

  it("a repeated query key in a redirect target is refused", async () => {
    const c = new IsellClient({ config });
    await login(c);
    await expect(c.getReceiptsHtml("10000069")).rejects.toMatchObject({ code: "site_changed" });
  });

  it("any page with a password box for a session request (login page served with 200) means the session is gone", async () => {
    const c = new IsellClient({ config });
    await login(c);
    await expect(c.getReceiptsHtml("10000068")).rejects.toBeInstanceOf(IsellSessionExpiredError);
  });

  it("maps 404, 5xx and timeouts", async () => {
    const c = new IsellClient({ config });
    await login(c);
    await expect(c.getReceiptsHtml("10000404")).rejects.toMatchObject({ code: "not_found" });
    await expect(c.getReceiptsHtml("10000500")).rejects.toMatchObject({ code: "http_5xx" });
    await expect(c.getReceiptsHtml("10000050")).rejects.toMatchObject({ code: "timeout" });
  });

  it("an unreachable server is a network error", async () => {
    const c = new IsellClient({ config: { baseUrl: "http://127.0.0.1:1", allowLoopback: true, timeoutMs: 500 } });
    await expect(login(c)).rejects.toMatchObject({ code: "network" });
  });

  it("an expired session (redirect to the login page) is reported so the session layer can log in again", async () => {
    const c = new IsellClient({ config, cookies: { sid: "stale" } });
    await expect(c.getReceiptsHtml("10000001")).rejects.toBeInstanceOf(IsellSessionExpiredError);
    expect(requests).toEqual(["GET /backoffice/bofinancial.pl?action=receipts&bookingid=10000001"]);
  });

  it("a saved session is reused without logging in again", async () => {
    const first = new IsellClient({ config });
    await login(first);
    requests = [];
    const second = new IsellClient({ config, cookies: first.exportCookies() });
    await second.getReceiptsHtml("10000001");
    expect(requests).toEqual(["GET /backoffice/bofinancial.pl?action=receipts&bookingid=10000001"]);
  });

  it("only ever issued allowlisted requests", async () => {
    const c = new IsellClient({ config });
    await login(c);
    await c.search("HAY-1000001");
    await c.getReceiptsHtml("10000001");
    const ok = /^(POST \/extranet\/login\.pl|GET \/extranet\/login\.pl|GET \/extranet\/|GET \/backoffice\/boportfolios\.pl\?.*|GET \/backoffice\/bofinancial\.pl\?action=receipts&bookingid=\d+)$/;
    for (const r of requests) expect(r).toMatch(ok);
  });
});

describe("errors", () => {
  it("IsellReaderError carries a code and a short detail, never HTML", () => {
    const e = new IsellReaderError("site_changed", "missing label: Balance Due");
    expect(e.code).toBe("site_changed");
    expect(e.message).toBe("iSell reader: site_changed (missing label: Balance Due)");
  });
});

describe("login redirects and the debug hook", () => {
  it("follows a RELATIVE Location (login.pl?msg=ok) and the landing hop after it", async () => {
    const c = new IsellClient({ config });
    expect(await c.login("relative-user", "x")).toEqual({ tradingName: "Test Travel Deals" });
    expect(requests).toEqual(["GET /extranet/login.pl", "POST /extranet/login.pl", "GET /extranet/login.pl?msg=ok", "GET /extranet/"]);
  });

  it("a login.pl hop that only carries a message (?error=1) is read as a login state (bad_login), not as a blocked redirect", async () => {
    const c = new IsellClient({ config });
    await expect(c.login("bounce-user", "x")).rejects.toMatchObject({ code: "bad_login" });
    expect(requests).toContain("GET /extranet/login.pl?error=1");
  });

  it("calls onHop for every request and redirect hop with method, status, path, key names, host flag and scheme: never values", async () => {
    const hops: IsellHop[] = [];
    const c = new IsellClient({ config, onHop: (h) => hops.push(h) });
    await c.login("agency.user", "right-password");
    await c.search("HAY-1000001");
    expect(hops.map((h) => `${h.method} ${h.status} ${h.path}`)).toEqual([
      "GET 200 /extranet/login.pl",
      "POST 302 /extranet/login.pl",
      "GET 200 /extranet/",
      "GET 200 /backoffice/boportfolios.pl",
    ]);
    expect(hops.at(-1)).toMatchObject({ queryKeys: ["reference", "submit"], sameHost: true, scheme: "http" });
    const text = JSON.stringify(hops);
    expect(text).not.toMatch(/right-password|agency\.user|HAY-1000001|session-1/);
  });

  it("reports a refused hop (status null) too", async () => {
    const hops: IsellHop[] = [];
    const c = new IsellClient({ config, onHop: (h) => hops.push(h) });
    await login(c);
    await c.getReceiptsHtml("10000066").catch(() => undefined);
    expect(hops.at(-1)).toMatchObject({ status: null, path: "/fusion/cardpayment.pl", queryKeys: ["ibos", "systemid"] });
  });
});
