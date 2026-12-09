import { describe, it, expect } from "vitest";
import type { Router } from "express";
import { bookingChecklistRoutes, clientBookingChecklistRoutes } from "./booking-checklist.routes";

function layers(router: Router) {
  return (router as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ name: string }> } }> }).stack
    .filter((l) => l.route)
    .map((l) => ({ path: l.route!.path, methods: Object.keys(l.route!.methods), handlers: l.route!.stack.map((s) => s.name) }));
}

describe("booking checklist routes", () => {
  it("the client tab is a GET with validation and no read-only block (social_media_manager may read)", () => {
    const [get] = layers(clientBookingChecklistRoutes);
    expect(get).toMatchObject({ path: "/", methods: ["get"] });
    expect(get?.handlers).not.toContain("blockReadOnlyClientRoles");
  });

  it("every write blocks read-only roles before anything else", () => {
    const writes = layers(bookingChecklistRoutes);
    expect(writes.map((w) => `${w.methods[0]} ${w.path}`)).toEqual(["put /:bookingId/passengers", "patch /:bookingId/steps"]);
    for (const w of writes) expect(w.handlers[0]).toBe("blockReadOnlyClientRoles");
  });
});
