import { describe, expect, it, vi } from "vitest";
import { createEditorSeed } from "./editor-seed";

const fakeEl = () => ({ innerHTML: "" }) as unknown as HTMLElement;

describe("createEditorSeed", () => {
  it("applies at once when the element is already mounted", () => {
    const seed = createEditorSeed();
    const el = fakeEl();
    seed.attach(el);
    const done = vi.fn();
    seed.request("<p>hi</p>", done);
    expect(el.innerHTML).toBe("<p>hi</p>");
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("waits for the element when requested before it mounts (general post in a portalled dialog)", () => {
    const seed = createEditorSeed();
    const done = vi.fn();
    seed.request("saved text", done);
    expect(done).not.toHaveBeenCalled();
    const el = fakeEl();
    seed.attach(el);
    expect(el.innerHTML).toBe("saved text");
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("applies only once: re-attaching never clobbers what the user typed", () => {
    const seed = createEditorSeed();
    const el = fakeEl();
    seed.request("saved", () => undefined);
    seed.attach(el);
    el.innerHTML = "saved, edited";
    seed.attach(null);
    seed.attach(el);
    expect(el.innerHTML).toBe("saved, edited");
  });

  it("a newer request replaces one that has not been applied", () => {
    const seed = createEditorSeed();
    const first = vi.fn();
    const second = vi.fn();
    seed.request("one", first);
    seed.request("two", second);
    const el = fakeEl();
    seed.attach(el);
    expect(el.innerHTML).toBe("two");
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("cancel drops a pending request", () => {
    const seed = createEditorSeed();
    seed.request("x", () => undefined);
    seed.cancel();
    const el = fakeEl();
    seed.attach(el);
    expect(el.innerHTML).toBe("");
  });
});
