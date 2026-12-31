import type { BrowserContext, Route } from "@playwright/test";
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { BASE_URL, BROWSER_LOG, PORTAL_HOSTNAME, PORTAL_ORIGIN, TWO_HOSTS } from "./env";

/**
 * Browser-side half of the outbound block. Every request the page makes that is not to the test
 * server is aborted, except api.postcodes.io, which gets a fake answer (the client form's postcode
 * lookup calls it straight from the browser).
 *
 * Aborted requests are recorded. A request to a host in IGNORED_HOSTS is aborted silently (it does
 * not fail the test); anything else is "unexpected" and the fixture fails the test with the list.
 *
 * Decision on fonts / analytics: Google Fonts is linked from client/index.html. It carries no
 * data and no behaviour, only typography, so it is aborted and ignored (the page falls back to
 * system fonts; no locator in the suite depends on a font). Analytics/tracking hosts are NOT on
 * the ignore list: if the app ever starts calling one, the test fails and a human decides.
 *
 * Customer pages (the Hub and the public quote) bundle their fonts and must never contact Google,
 * so there the two font hosts are NOT ignored.
 */
export const IGNORED_HOSTS: Record<string, string> = {
  "fonts.googleapis.com": "Google Fonts stylesheet linked from client/index.html; typography only",
  "fonts.gstatic.com": "Google Fonts font files; typography only",
};

export function isCustomerPage(pageUrl: string): boolean {
  if (!URL.canParse(pageUrl)) return false;
  const { pathname } = new URL(pageUrl);
  return pathname === "/portal" || pathname.startsWith("/portal/") || pathname.startsWith("/view-quote/");
}

/** Whether a blocked request is let off: a listed host, asked for by anything but a customer page. */
export function isIgnoredRequest(host: string, pageUrl: string): boolean {
  return Object.hasOwn(IGNORED_HOSTS, host) && !isCustomerPage(pageUrl);
}

/**
 * Chromium flag as a second layer: every hostname except the listed ones fails to resolve. Exact names only (never a
 * wildcard), so in the two-host run portal.localhost resolves and any other name, other.localhost included, does not.
 */
export function browserArgsFor(hostnames: readonly string[]): string[] {
  return [`--host-resolver-rules=MAP * ~NOTFOUND, ${hostnames.map((h) => `EXCLUDE ${h}`).join(", ")}`];
}

export const BROWSER_ARGS = browserArgsFor(TWO_HOSTS ? ["localhost", "127.0.0.1", PORTAL_HOSTNAME] : ["localhost", "127.0.0.1"]);

/** The only origins the page may talk to: the test server, and in the two-host run its portal host name (same server). */
export function allowedOriginsFor(testOrigin: string, portalOrigin: string | null): Set<string> {
  return new Set(portalOrigin ? [testOrigin, portalOrigin] : [testOrigin]);
}

export const FAKE_POSTCODE = { postcode: "NE1 4ST", district: "Newcastle upon Tyne", country: "England" } as const;

export interface AbortedRequest {
  url: string;
  host: string;
  resourceType: string;
  ignored: boolean;
}

const allowedOrigins = allowedOriginsFor(new URL(BASE_URL).origin, TWO_HOSTS ? new URL(PORTAL_ORIGIN).origin : null);

function fakePostcodeResponse(url: URL): { status: number; body: unknown } {
  const asked = decodeURIComponent(url.pathname.split("/").pop() ?? "").replace(/\s+/g, "").toUpperCase();
  if (asked === FAKE_POSTCODE.postcode.replace(/\s+/g, "")) {
    return {
      status: 200,
      body: {
        status: 200,
        result: {
          postcode: FAKE_POSTCODE.postcode,
          admin_district: FAKE_POSTCODE.district,
          country: FAKE_POSTCODE.country,
        },
      },
    };
  }
  return { status: 404, body: { status: 404, error: "Invalid postcode" } };
}

/** Appends one violation to the browser log (same line format as the server log). */
export function recordBrowserViolation(entry: AbortedRequest, logFile: string = BROWSER_LOG): void {
  mkdirSync(path.dirname(logFile), { recursive: true });
  appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), host: entry.host, port: null, stack: [`${entry.resourceType} ${entry.url}`] }) + "\n");
}

/** The page that asked. A service worker's request has no frame. */
function pageUrlOf(route: Route): string {
  try {
    return route.request().frame().url();
  } catch {
    return "";
  }
}

/** Installs the guard on a context and returns the live list of aborted requests. */
export async function installBrowserGuard(context: BrowserContext): Promise<AbortedRequest[]> {
  const aborted: AbortedRequest[] = [];
  await context.route(
    (url) => !allowedOrigins.has(url.origin) && (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "ws:" || url.protocol === "wss:"),
    async (route: Route) => {
      const url = new URL(route.request().url());
      if (url.hostname === "api.postcodes.io" && route.request().method() === "GET") {
        const { status, body } = fakePostcodeResponse(url);
        await route.fulfill({
          status,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify(body),
        });
        return;
      }
      const entry: AbortedRequest = {
        url: url.origin + url.pathname,
        host: url.hostname,
        resourceType: route.request().resourceType(),
        ignored: isIgnoredRequest(url.hostname, pageUrlOf(route)),
      };
      aborted.push(entry);
      // Recorded to a file too, so the global teardown fails the run even if the test is test.fail or is retried.
      if (!entry.ignored) recordBrowserViolation(entry);
      await route.abort("blockedbyclient");
    },
  );
  return aborted;
}

export function unexpectedRequests(aborted: AbortedRequest[]): AbortedRequest[] {
  return aborted.filter((a) => !a.ignored);
}
