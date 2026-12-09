import { describe, it, expect } from "vitest";
import router from "./client-passenger.routes";

function routes() {
  return (router as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ name: string }> } }> }).stack
    .filter((l) => l.route)
    .map((l) => ({ key: `${Object.keys(l.route!.methods)[0]} ${l.route!.path}`, handlers: l.route!.stack.map((s) => s.name) }));
}

describe("client passenger routes: passport scan", () => {
  it("POST /passport-read is registered, blocks read-only roles first, hides the response from the logger, and takes the photo", () => {
    const scan = routes().find((r) => r.key === "post /passport-read");
    expect(scan).toBeDefined();
    expect(scan?.handlers[0]).toBe("blockReadOnlyClientRoles");
    expect(scan?.handlers).toContain("noResponseLog");
    expect(scan?.handlers).toContain("acceptPassportPhoto");
  });

  it("is registered before the /:passengerId routes so it can never be read as an id", () => {
    const keys = routes().map((r) => r.key);
    const scanAt = keys.indexOf("post /passport-read");
    for (const idRoute of ["patch /:passengerId", "delete /:passengerId"]) expect(scanAt).toBeLessThan(keys.indexOf(idRoute));
  });
});
