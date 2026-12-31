import { describe, it, expect } from "vitest";
import { allowedOriginsFor, browserArgsFor, isIgnoredRequest } from "./browser-guard";

describe("browserArgsFor", () => {
  it("is exactly the main suite's flag for localhost only", () => {
    expect(browserArgsFor(["localhost", "127.0.0.1"])).toEqual(["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"]);
  });

  it("lets the portal host name resolve by exact name, never by wildcard, so every other name still fails", () => {
    const [arg] = browserArgsFor(["localhost", "127.0.0.1", "portal.localhost"]);
    expect(arg).toContain("EXCLUDE portal.localhost");
    expect(arg).not.toContain("*.localhost");
    expect(arg.startsWith("--host-resolver-rules=MAP * ~NOTFOUND")).toBe(true);
    expect(arg).not.toContain("other.localhost");
  });
});

describe("allowedOriginsFor", () => {
  it("allows only the test server in the main suite", () => {
    expect([...allowedOriginsFor("http://localhost:5055", null)]).toEqual(["http://localhost:5055"]);
  });
  it("adds the portal host name in the two-host run, and nothing else", () => {
    const origins = allowedOriginsFor("http://localhost:5057", "http://portal.localhost:5057");
    expect(origins.has("http://portal.localhost:5057")).toBe(true);
    expect(origins.has("http://other.localhost:5057")).toBe(false);
    expect(origins.has("https://evil.example")).toBe(false);
  });
});

describe("isIgnoredRequest", () => {
  const fonts = ["fonts.googleapis.com", "fonts.gstatic.com"];

  it("lets Google Fonts off on staff pages", () => {
    for (const host of fonts) {
      expect(isIgnoredRequest(host, "http://localhost:5055/agency/profile")).toBe(true);
      expect(isIgnoredRequest(host, "http://localhost:5055/portal-settings")).toBe(true);
    }
  });

  it("fails them on the Hub and the public quote", () => {
    for (const host of fonts) {
      for (const path of ["/portal", "/portal/login?agency=x", "/view-quote/abc"]) {
        expect(isIgnoredRequest(host, `http://localhost:5055${path}`), path).toBe(false);
      }
    }
  });

  it("never lets off a host that is not listed, and tolerates a request with no page", () => {
    expect(isIgnoredRequest("evil.example", "http://localhost:5055/dashboard")).toBe(false);
    expect(isIgnoredRequest("fonts.gstatic.com", "")).toBe(true);
  });
});
