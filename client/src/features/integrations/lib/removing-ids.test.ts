import { describe, expect, it } from "vitest";
import { addRemoving, dropRemoving } from "./removing-ids";

describe("removing ids", () => {
  it("keeps several disconnects in flight, and one finishing leaves the others alone", () => {
    let ids: ReadonlySet<string> = new Set();
    ids = addRemoving(ids, "a");
    ids = addRemoving(ids, "b");
    expect([...ids]).toEqual(["a", "b"]);
    ids = dropRemoving(ids, "a");
    expect(ids.has("a")).toBe(false);
    expect(ids.has("b")).toBe(true);
  });
  it("never changes the set it was given (React state stays immutable)", () => {
    const start: ReadonlySet<string> = new Set(["a"]);
    addRemoving(start, "b");
    dropRemoving(start, "a");
    expect([...start]).toEqual(["a"]);
  });
  it("dropping an id that is not there changes nothing", () => {
    expect([...dropRemoving(new Set(["a"]), "z")]).toEqual(["a"]);
  });
});
