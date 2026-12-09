import { describe, it, expect } from "vitest";
import router from "./client-file.routes";
import { bookingUploadValidator, updateFileValidator } from "./client-file.validator";

const ID = "3f6c9a52-1d2b-4e8f-9a41-0b7c5d6e8f10";

describe("updateFileValidator", () => {
  const parse = (body: unknown) => updateFileValidator.safeParse({ params: { id: "f1" }, body });
  it("accepts clientVisible, section, or both", () => {
    expect(parse({ clientVisible: false }).success).toBe(true);
    expect(parse({ section: "boarding" }).success).toBe(true);
    expect(parse({ clientVisible: true, section: "other" }).success).toBe(true);
  });
  it("needs at least one, and refuses unknown sections and extra keys", () => {
    expect(parse({}).success).toBe(false);
    expect(parse({ section: "nope" }).success).toBe(false);
    expect(parse({ clientVisible: "yes" }).success).toBe(false);
    expect(parse({ clientVisible: true, category: "x" }).success).toBe(false);
  });
});

describe("bookingUploadValidator", () => {
  it("needs uuid client and booking ids", () => {
    expect(bookingUploadValidator.safeParse({ params: { clientId: ID, bookingId: ID } }).success).toBe(true);
    expect(bookingUploadValidator.safeParse({ params: { clientId: "x", bookingId: ID } }).success).toBe(false);
    expect(bookingUploadValidator.safeParse({ params: { clientId: ID, bookingId: "x" } }).success).toBe(false);
  });
});

describe("client file routes", () => {
  const stack = (router as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean>; stack: Array<{ name: string }> } }> }).stack
    .filter((l) => l.route)
    .map((l) => ({ key: `${Object.keys(l.route!.methods)[0]} ${l.route!.path}`, handlers: l.route!.stack.map((s) => s.name) }));

  it("the booking upload and the visibility/section patch both block read-only roles first", () => {
    for (const key of ["post /client/:clientId/booking/:bookingId", "patch /:id"]) {
      expect(stack.find((r) => r.key === key)?.handlers[0]).toBe("blockReadOnlyClientRoles");
    }
  });

  it("the existing endpoints are still there", () => {
    const keys = stack.map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(["get /client/:clientId", "post /client/:clientId", "get /:id/download", "delete /:id"]));
  });
});
