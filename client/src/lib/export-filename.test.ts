import { describe, expect, it } from "vitest";
import { filenameFromContentDisposition } from "./export-filename";

describe("filenameFromContentDisposition", () => {
  it("reads a quoted filename", () => {
    expect(filenameFromContentDisposition('attachment; filename="team-sales-2026-12-10.csv"', "x.csv")).toBe("team-sales-2026-12-10.csv");
  });
  it("reads an unquoted filename", () => {
    expect(filenameFromContentDisposition("attachment; filename=team-sales.csv", "x.csv")).toBe("team-sales.csv");
  });
  it("prefers the encoded filename", () => {
    expect(filenameFromContentDisposition("attachment; filename=\"a.csv\"; filename*=UTF-8''team%20sales.csv", "x.csv")).toBe("team sales.csv");
  });
  it("falls back when missing", () => {
    expect(filenameFromContentDisposition(undefined, "team-sales.csv")).toBe("team-sales.csv");
    expect(filenameFromContentDisposition("attachment", "team-sales.csv")).toBe("team-sales.csv");
  });
});
