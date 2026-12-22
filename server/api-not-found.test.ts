import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// server/index.ts mounts every API router and then the static / Vite catch-all (which answers any other GET with the app's
// HTML page). Between them an unknown /api path must be a JSON 404. A source-order check, like the iSell mounting test.
const source = readFileSync(join(__dirname, "index.ts"), "utf8");
const at = (needle: string): number => {
  const i = source.indexOf(needle);
  expect(i, needle).toBeGreaterThan(-1);
  return i;
};

describe("unknown /api paths", () => {
  it("answer a JSON 404, after every API router and before the HTML catch-all", () => {
    const handler = at('app.use("/api", (_req, res) => {');
    expect(source.slice(handler, handler + 200)).toContain('res.status(404).json({ success: false, message: "Not found" })');
    for (const router of ['app.use("/api/v2", v2Routes)', 'app.use("/api", routes)', 'app.use("/api/portal", portalRoutes)', 'app.use("/api/public/quote"', 'app.use("/api/facebook"']) {
      expect(at(router), router).toBeLessThan(handler);
    }
    expect(handler).toBeLessThan(at("serveStatic(app)"));
    expect(handler).toBeLessThan(at("setupVite(httpServer, app)"));
  });

  it("the JSON 404 sits before the global error handler is irrelevant to it, and the OAuth discovery 404 stays", () => {
    expect(source).toContain("oauth-authorization-server|oauth-protected-resource|openid-configuration");
  });
});
