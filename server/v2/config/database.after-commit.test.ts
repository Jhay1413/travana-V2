import { describe, expect, it } from "vitest";
import { afterCommit } from "./database";

describe("afterCommit", () => {
  it("runs at once when there is no transaction", () => {
    let ran = false;
    afterCommit(() => {
      ran = true;
    });
    expect(ran).toBe(true);
  });
});
