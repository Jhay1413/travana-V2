import { describe, expect, it, vi } from "vitest";
import { scrollToHash, splitHref } from "./marketing-scroll";

describe("splitHref", () => {
  it("splits a path and its anchor", () => {
    expect(splitHref("/#story")).toEqual({ path: "/", hash: "story" });
  });

  it("has no hash for a plain path", () => {
    expect(splitHref("/platform")).toEqual({ path: "/platform", hash: "" });
  });

  it("treats a lone # as an empty anchor", () => {
    expect(splitHref("#")).toEqual({ path: "", hash: "" });
  });
});

describe("scrollToHash", () => {
  function fakes(found: boolean) {
    const scrollIntoView = vi.fn();
    const scrollTo = vi.fn();
    const doc = { getElementById: vi.fn(() => (found ? { scrollIntoView } : null)) } as unknown as Document;
    const win = { scrollTo } as unknown as Window;
    return { scrollIntoView, scrollTo, doc, win };
  }

  it("scrolls the named element into view", () => {
    const { scrollIntoView, scrollTo, doc, win } = fakes(true);
    scrollToHash("#story", doc, win);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("goes to the top when there is no hash", () => {
    const { scrollIntoView, scrollTo, doc, win } = fakes(true);
    scrollToHash("", doc, win);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("goes to the top, without throwing, for a malformed escape like #%", () => {
    const { scrollTo, doc, win } = fakes(true);
    expect(() => scrollToHash("#%", doc, win)).not.toThrow();
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it("goes to the top when the element does not exist", () => {
    const { scrollTo, doc, win } = fakes(false);
    scrollToHash("#nope", doc, win);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });
});
