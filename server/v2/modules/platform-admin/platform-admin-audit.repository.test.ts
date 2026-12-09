import { describe, it, expect, vi } from "vitest";

vi.mock("../../config/database", () => ({ db: {} }));

import { actionMatcher } from "./platform-admin-audit.repository";

describe("actionMatcher", () => {
  it("treats an entry ending in a dot as a prefix", () => {
    expect(actionMatcher("member.")).toEqual({ kind: "prefix", value: "member.%" });
    expect(actionMatcher("targets.")).toEqual({ kind: "prefix", value: "targets.%" });
  });

  it("escapes LIKE wildcards and the escape character in prefixes", () => {
    expect(actionMatcher(String.raw`a%b_c\d.`)).toEqual({ kind: "prefix", value: String.raw`a\%b\_c\\d.%` });
  });

  it("treats an entry without a trailing dot as an exact action (no variants)", () => {
    expect(actionMatcher("homeworker.archive")).toEqual({ kind: "exact", value: "homeworker.archive" });
  });
});
